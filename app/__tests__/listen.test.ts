import { shouldShowPartnerAwayNotice } from '../src/lib/listenRoomLogic';
import { hasSharedStartFor, isNetOnline, isSnapshotRequest, mergePlayedMs, parseRoomSnapshot, partnerCameBackReady, resumePositionMs, shouldAdoptSnapshot, shouldCueAdoptedSnapshot, shouldReconnectOnline, shouldRejectFreshStart, pausedControlPositionMs, isOwnBufferingToast, roomPresenceStatus, shouldPauseForAbsentPartner, absentPausePositionMs, PARTNER_ABSENT_GRACE_MS, shouldCommandLocalPlayer, shouldSeekOnRemotePause, mayAutoPlay, isPartnerMissing, isWaitingForStart } from '../src/lib/listenRoomLogic';
import { accumulatePlayTime, applyControlBeforeSend, belongsToSession, canAdvanceAfterQueueRefresh, canCorrectDrift, canMirrorPlayerPlay, canPlayInRoom, canUseTransport, clearTimerOnTrackChange, clearTimerRef, controlChangesTrack, controlDelayMs, controlMatchesCurrentTrack, controlSendSucceeded, initialPresenceState, isCurrentAttempt, isLatestControl, isListenElectedSender, mergePendingQueueControl, nativeStateAction, playerErrorMatchesTrack, playerEventMatchesTrack, seekPlaysAfter, shouldCancelStartForAway, shouldCancelUnconfirmedStart, shouldExpireReadyForEmptyQueue, shouldIgnoreRemoteBufferPause, shouldMarkCurrentPlayed, shouldMirrorPlayerState, shouldResetForPreStartPause, shouldResumeAfterBufferReady, shouldResumeAfterRejoin, shouldSeekForResume, shouldSignalBufferReady, stampCtl, stopsRoom, updateDeferredLoadForControl, type BufferReadySignal, type TimerRef } from '../src/lib/listenRoomLogic';
import { newerCtl, type Ctl } from '../src/lib/listenSync';
import { ERROR_COPY } from '../src/lib/errors';
import { LISTEN_FEATURE_KEYS, listenHubLine } from '../src/lib/listen';
import { listenDateInputForPreview, nextWeeklyOccurrence, schedulePartsInZone } from '../src/lib/listenDateTime';
import { decideTapTarget, listenNotificationMatchesCouple } from '../src/lib/notificationsLogic';
import { FEATURE_COPY, proRequiredFeature } from '../src/lib/proLogic';

const facts = { now: 0, myId: 'me', proposals: null, letters: null };

describe('Listen together', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  test('has friendly copy for the new server errors', () => {
    expect(ERROR_COPY.QUEUE_FULL).toBe('Your queue is full (50 songs). Play or remove one first.');
    expect(ERROR_COPY.ALREADY_QUEUED).toBe('That song is already in your queue.');
    expect(ERROR_COPY.NOT_YOUR_PICK).toBe("It’s their pick. Take the pick to add yours.");
    expect(ERROR_COPY.LISTEN_NOT_OPEN).toBe('This session has ended. Open the room again.');
  });

  test.each([
    [{ kind: 'listen_invite' }, { pathname: '/listen' }],
    [{ kind: 'listen_date' }, { pathname: '/listen' }],
    [{ kind: 'listen_jam', couple_id: 'couple-a', url: 'https://open.spotify.com/jam/abc123' }, { pathname: 'https://open.spotify.com/jam/abc123' }],
    [{ kind: 'listen_jam', couple_id: 'couple-a', url: 'https://spotify.link/AbC123xyz' }, { pathname: 'https://spotify.link/AbC123xyz' }],
    [{ kind: 'listen_jam', couple_id: 'couple-a', url: 'https://spotify.link/abc_123' }, { pathname: '/listen' }],
    [{ kind: 'listen_jam', couple_id: 'couple-a', url: 'https://example.com/jam/abc123' }, { pathname: '/listen' }],
    [{ kind: 'listen_jam', url: 'https://open.spotify.com/jam/abc123' }, { pathname: '/listen' }],
  ])('routes notification %#', (data, expected) => {
    expect(decideTapTarget(data, facts)).toEqual(expected);
  });

  test('ignores listen notifications from another couple', () => {
    for (const kind of ['listen_invite', 'listen_date', 'listen_jam']) {
      expect(listenNotificationMatchesCouple({ kind, couple_id: 'old-couple' }, 'current-couple')).toBe(false);
      expect(listenNotificationMatchesCouple({ kind, couple_id: 'current-couple' }, 'current-couple')).toBe(true);
      expect(listenNotificationMatchesCouple({ kind }, 'current-couple')).toBe(true);
    }
    expect(listenNotificationMatchesCouple({ kind: 'song', couple_id: 'old-couple' }, 'current-couple')).toBe(true);
  });

  test('saves the adjusted preview time for a DST gap', () => {
    const timezone = 'America/New_York';
    const nextSundayAt0230 = nextWeeklyOccurrence(0, 2 * 60 + 30, timezone, new Date('2026-03-01T12:00:00Z'));
    const preview = schedulePartsInZone(nextSundayAt0230, timezone);
    expect(preview).toEqual({ weekday: 0, minutes: 3 * 60 + 30 });
    expect(listenDateInputForPreview(preview)).toEqual({ weekday: 0, localTime: '03:30' });
  });

  test('builds the hub line for empty and populated queues', () => {
    expect(listenHubLine(0, false, null)).toEqual({ key: 'listen.hubEmpty' });
    expect(listenHubLine(2, false, null)).toEqual({ key: 'listen.hubQueue', params: { count: 2 } });
    expect(listenHubLine(0, true, 'Sam')).toEqual({ key: 'listen.hubPartnerHere', params: { name: 'Sam' } });
  });

  test('registers all listen Pro gates and their copy', () => {
    expect(LISTEN_FEATURE_KEYS).toEqual(['listen_hearts', 'listen_save', 'listen_history', 'listen_date']);
    for (const key of LISTEN_FEATURE_KEYS) {
      expect(FEATURE_COPY[key]).toBeDefined();
      expect(proRequiredFeature({ message: 'PRO_REQUIRED', details: key })).toBe(key);
    }
  });

  const draft = { action: 'skip' as const, queueId: 'q', videoId: 'v', positionMs: 5, playing: false, at: 10, by: 'me' };

  test('stamps controls with the server time so the sender orders its own control', () => {
    const sent = stampCtl(draft, 1234);
    expect(sent.sentAt).toBe(1234);
    expect(sent.at).toBe(10);
    expect(newerCtl(stampCtl(draft, 1000), sent)).toBe(true);
  });

  test('blocks Play until a shared start has happened in the current session', () => {
    expect(canUseTransport('session-a', null)).toBe(false);
    expect(canUseTransport('session-b', 'session-a')).toBe(false);
    expect(canUseTransport('session-a', 'session-a')).toBe(true);
  });

  test('a pause before the shared start returns both members to ready', () => {
    expect(shouldResetForPreStartPause('pause', 'session-a', null)).toBe(true);
    expect(shouldResetForPreStartPause('pause', 'session-a', 'session-a')).toBe(false);
    expect(shouldResetForPreStartPause('play', 'session-a', null)).toBe(false);
  });

  test('crossed buffering pauses do not pause a phone that is buffering too', () => {
    expect(shouldIgnoreRemoteBufferPause('buffering', true)).toBe(true);
    expect(shouldIgnoreRemoteBufferPause('buffering', false)).toBe(false);
    expect(shouldIgnoreRemoteBufferPause('left', true)).toBe(false);
  });

  test('only the elected sender resumes a matching buffering pause after the player is ready', () => {
    const bufferingPause = stampCtl({ ...draft, action: 'pause', videoId: 'video-a', queueId: 'song-a', playing: false, reason: 'buffering' }, 1000);
    const ready: BufferReadySignal = { sessionId: 'session-a', queueId: 'song-a', videoId: 'video-a', positionMs: 42_000, by: 'partner' };
    expect(isListenElectedSender('a', 'b')).toBe(true);
    expect(isListenElectedSender('b', 'a')).toBe(false);
    expect(shouldResumeAfterBufferReady(bufferingPause, ready, 'session-a', 'session-a', 'song-a', 'video-a', true)).toBe(true);
    expect(shouldResumeAfterBufferReady(bufferingPause, ready, 'session-a', 'session-a', 'song-a', 'video-a', false)).toBe(false);
    expect(shouldResumeAfterBufferReady(bufferingPause, ready, 'session-b', 'session-b', 'song-a', 'video-a', true)).toBe(false);
    expect(shouldResumeAfterBufferReady(bufferingPause, ready, 'session-a', 'session-a', 'song-b', 'video-a', true)).toBe(false);
    expect(shouldResumeAfterBufferReady({ ...bufferingPause, reason: undefined }, ready, 'session-a', 'session-a', 'song-a', 'video-a', true)).toBe(false);
    const resumed = stampCtl({ ...draft, action: 'play', queueId: 'song-a', videoId: 'video-a', positionMs: ready.positionMs, playing: true }, 1001);
    expect(newerCtl(bufferingPause, resumed)).toBe(true);
  });

  test('a player signals that buffering cleared when it starts or remains paused', () => {
    expect(shouldSignalBufferReady('playing', true)).toBe(true);
    expect(shouldSignalBufferReady('paused', true)).toBe(true);
    expect(shouldSignalBufferReady('buffering', true)).toBe(false);
    expect(shouldSignalBufferReady('playing', false)).toBe(false);
  });

  test('controls for a different queue item must resolve that item first', () => {
    expect(controlChangesTrack('song-a', 'song-b')).toBe(true);
    expect(controlChangesTrack('song-b', 'song-b')).toBe(false);
    expect(controlChangesTrack(null, 'song-b')).toBe(true);
  });

  test('room playback requires both route focus and an active app', () => {
    expect(canPlayInRoom(true, true)).toBe(true);
    expect(canPlayInRoom(false, true)).toBe(false);
    expect(canPlayInRoom(true, false)).toBe(false);
  });

  test('embed playback follows the same shared-start, rejoin, focus and app gates as room Play', () => {
    expect(canMirrorPlayerPlay('session-a', 'session-a', false, false, true, true)).toBe(true);
    expect(canMirrorPlayerPlay('session-a', null, false, false, true, true)).toBe(false);
    expect(canMirrorPlayerPlay('session-a', 'session-a', true, false, true, true)).toBe(false);
    expect(canMirrorPlayerPlay('session-a', 'session-a', false, false, false, true)).toBe(false);
  });

  test('an embed pause the room did not request becomes a room pause control', () => {
    const pausedEvent = { type: 'state' as const, state: 'paused' as const, positionMs: 72_000, durationMs: 180_000, videoId: 'video-a' };
    const latestRoomControl = { playing: true };
    expect(pausedEvent.type).toBe('state');
    expect(shouldMirrorPlayerState(pausedEvent.state, true, true, latestRoomControl.playing, 5_000, 600)).toBe(true);
    expect(nativeStateAction(pausedEvent.state)).toBe('pause');
  });

  test('requested embed state echoes are suppressed only during the short echo window', () => {
    expect(shouldMirrorPlayerState('paused', true, true, false, 1_000, 500)).toBe(false);
    expect(shouldMirrorPlayerState('paused', true, true, false, 1_000, 1_001)).toBe(true);
    expect(shouldMirrorPlayerState('paused', false, true, true, 1_000, 500)).toBe(false);
  });

  test('a previously started session resumes only after both people are ready again', () => {
    expect(shouldResumeAfterRejoin(true, true, true)).toBe(true);
    expect(shouldResumeAfterRejoin(true, false, true)).toBe(false);
    expect(shouldResumeAfterRejoin(false, true, true)).toBe(false);
    expect(shouldResumeAfterRejoin(true, true, false)).toBe(false);
  });

  test('stale player state and ticks are ignored when tagged for another song', () => {
    expect(playerEventMatchesTrack('video-a', 'video-a')).toBe(true);
    expect(playerEventMatchesTrack('video-a', 'video-b')).toBe(false);
    expect(playerEventMatchesTrack(undefined, 'video-b')).toBe(true);
  });

  test('a timer that fires before the synchronized start is re-armed for the remaining delay', () => {
    expect(controlDelayMs(1_000, 880)).toBe(120);
    expect(controlDelayMs(1_000, 1_020)).toBe(0);
  });

  test('drift correction waits until the shared control execution time', () => {
    const start = stampCtl({ ...draft, action: 'start', queueId: 'song-a', playing: true, at: 3_000 }, 100);
    expect(canCorrectDrift(start, 'song-a', 2_979)).toBe(false);
    expect(canCorrectDrift(start, 'song-a', 2_980)).toBe(true);
    expect(canCorrectDrift(start, 'song-b', 3_000)).toBe(false);
  });

  test('resume avoids a seek when drift is within the tolerance', () => {
    expect(shouldSeekForResume(10_000, 11_500)).toBe(false);
    expect(shouldSeekForResume(10_000, 11_501)).toBe(true);
  });

  test('a failed start broadcast is not accepted', () => {
    expect(controlSendSucceeded('ok')).toBe(true);
    expect(controlSendSucceeded('error')).toBe(false);
    expect(controlSendSucceeded('timed out')).toBe(false);
  });

  test('a timed out start is cancelled only by the attempt that still owns its key', () => {
    expect(shouldCancelUnconfirmedStart('start', true, true, true)).toBe(true);
    expect(shouldCancelUnconfirmedStart('start', false, true, true)).toBe(false);
    expect(shouldCancelUnconfirmedStart('start', true, false, true)).toBe(false);
    expect(shouldCancelUnconfirmedStart('play', true, true, true)).toBe(false);
  });

  test('a failed queue refresh cannot advance Skip using stale or missing data', () => {
    expect(canAdvanceAfterQueueRefresh('success', true)).toBe(true);
    expect(canAdvanceAfterQueueRefresh('error', true)).toBe(false);
    expect(canAdvanceAfterQueueRefresh('success', false)).toBe(false);
  });

  test('an empty stopped queue expires Ready for both members', () => {
    expect(shouldExpireReadyForEmptyQueue(0, false, true)).toBe(true);
    expect(shouldExpireReadyForEmptyQueue(0, true, true)).toBe(false);
    expect(shouldExpireReadyForEmptyQueue(1, false, true)).toBe(false);
  });

  test('start waits for broadcast acknowledgement before local playback; transport controls apply immediately', () => {
    expect(applyControlBeforeSend('start')).toBe(false);
    expect(applyControlBeforeSend('play', true)).toBe(false);
    expect(applyControlBeforeSend('play')).toBe(true);
    expect(applyControlBeforeSend('pause')).toBe(true);
    expect(applyControlBeforeSend('seek')).toBe(true);
    expect(applyControlBeforeSend('skip')).toBe(true);
  });

  test('the shared start timer still runs when the current control is an equivalent copy', () => {
    const start = stampCtl({ ...draft, action: 'start', queueId: 'song-a', videoId: 'video-a', playing: true, at: 3000 }, 100);
    expect(isLatestControl({ ...start }, start)).toBe(true);
    const pause = stampCtl({ ...draft, action: 'pause', queueId: 'song-a', videoId: 'video-a', playing: false, at: 2000 }, 200);
    expect(isLatestControl(pause, start)).toBe(false);
    expect(isLatestControl({ ...start, playing: false }, start)).toBe(false);
  });

  test('initial presence follows focus and app activity', () => {
    expect(initialPresenceState(true, true)).toBe('here');
    expect(initialPresenceState(false, true)).toBe('away');
    expect(initialPresenceState(true, false)).toBe('away');
  });

  test('presence acknowledgements are ignored after a newer attempt', () => {
    expect(isCurrentAttempt(8, 8)).toBe(true);
    expect(isCurrentAttempt(9, 8)).toBe(false);
  });

  test('a partner leaving before the scheduled shared start cancels the countdown', () => {
    const start = stampCtl({ ...draft, action: 'start', at: 5000, playing: true }, 1000);
    expect(shouldCancelStartForAway(start, false, 4999)).toBe(true);
    expect(shouldCancelStartForAway(start, false, 5000)).toBe(false);
    expect(shouldCancelStartForAway(start, true, 4000)).toBe(false);
  });

  test('end events apply only to the currently active listen session', () => {
    expect(belongsToSession('session-a', 'session-a')).toBe(true);
    expect(belongsToSession('session-a', 'session-b')).toBe(false);
    expect(belongsToSession(null, 'session-a')).toBe(false);
  });

  test('only errors tagged for the current video can mark it blocked', () => {
    expect(playerErrorMatchesTrack('video-a', 'video-a')).toBe(true);
    expect(playerErrorMatchesTrack('video-a', 'video-b')).toBe(false);
    expect(playerErrorMatchesTrack(undefined, 'video-b')).toBe(false);
  });

  test('drift correction only compares the control for the current queue item', () => {
    expect(controlMatchesCurrentTrack('song-a', 'song-a')).toBe(true);
    expect(controlMatchesCurrentTrack('song-a', 'song-b')).toBe(false);
    expect(controlMatchesCurrentTrack('song-a', null)).toBe(false);
  });

  test('a newer pause updates a deferred start load before player readiness', () => {
    const deferred = { videoId: 'video-a', positionMs: 0, play: true };
    const start = stampCtl({ ...draft, action: 'start', at: 3000, playing: true }, 100);
    const pause = stampCtl({ ...draft, action: 'pause', videoId: 'video-a', positionMs: 8750, playing: false, at: 2000 }, 200);
    expect(newerCtl(start, pause)).toBe(true);
    expect(updateDeferredLoadForControl(deferred, pause)).toEqual({ videoId: 'video-a', positionMs: 8750, play: false });
  });

  test('a newer Play updates a deferred load after a pause', () => {
    const deferred = { videoId: 'video-a', positionMs: 8750, play: false };
    const play = stampCtl({ ...draft, action: 'play', videoId: 'video-a', positionMs: 9100, playing: true }, 300);
    expect(updateDeferredLoadForControl(deferred, play)).toEqual({ videoId: 'video-a', positionMs: 9100, play: true });
  });

  test('a control for another video cannot rewrite a deferred load', () => {
    const deferred = { videoId: 'video-a', positionMs: 8750, play: false };
    const control = stampCtl({ ...draft, action: 'play', videoId: 'video-b', positionMs: 9100, playing: true }, 300);
    expect(updateDeferredLoadForControl(deferred, control)).toEqual(deferred);
  });

  test('same-song pause replaces a pending start, but a different song clears it', () => {
    const pending = stampCtl({ ...draft, action: 'start', queueId: 'song-b', playing: true }, 100);
    const pauseB = stampCtl({ ...draft, action: 'pause', queueId: 'song-b', playing: false }, 200);
    const pauseC = stampCtl({ ...draft, action: 'pause', queueId: 'song-c', playing: false }, 300);
    expect(mergePendingQueueControl(pending, pauseB)).toBe(pauseB);
    expect(mergePendingQueueControl(pending, pauseC)).toBeNull();
  });

  test('a skip with playing false stops the room, other controls do not', () => {
    expect(stopsRoom(stampCtl(draft, 1))).toBe(true);
    expect(stopsRoom(stampCtl({ ...draft, playing: true }, 1))).toBe(false);
    expect(stopsRoom(stampCtl({ ...draft, action: 'pause' }, 1))).toBe(false);
  });

  test('native player pause maps to a pause control, not a seek', () => {
    expect(nativeStateAction('paused')).toBe('pause');
    expect(nativeStateAction('playing')).toBe('play');
    expect(nativeStateAction('buffering')).toBeNull();
  });

  test('a received seek with playing false stays paused', () => {
    expect(seekPlaysAfter(stampCtl({ ...draft, action: 'seek', playing: false }, 1))).toBe(false);
    expect(seekPlaysAfter(stampCtl({ ...draft, action: 'seek', playing: true }, 1))).toBe(true);
  });

  test('clearing the buffering timer prevents the pause', () => {
    jest.useFakeTimers();
    const fired = jest.fn();
    const ref: TimerRef = { current: setTimeout(fired, 700) as unknown as TimerRef['current'] };
    clearTimerRef(ref);
    jest.advanceTimersByTime(1000);
    expect(fired).not.toHaveBeenCalled();
    expect(ref.current).toBeNull();
    jest.useRealTimers();
  });

  test('track changes clear a pending buffering pause', () => {
    jest.useFakeTimers();
    const fired = jest.fn();
    const ref: TimerRef = { current: setTimeout(fired, 700) as unknown as TimerRef['current'] };
    expect(clearTimerOnTrackChange(ref, 'song-a', 'song-b')).toBe(true);
    expect(clearTimerOnTrackChange(ref, 'song-a', 'song-a')).toBe(false);
    jest.advanceTimersByTime(1000);
    expect(fired).not.toHaveBeenCalled();
    const sameTrackFired = jest.fn();
    const sameTrackTimer: TimerRef = { current: setTimeout(sameTrackFired, 700) as unknown as TimerRef['current'] };
    expect(clearTimerOnTrackChange(sameTrackTimer, 'song-b', 'song-b')).toBe(false);
    jest.advanceTimersByTime(700);
    expect(sameTrackFired).toHaveBeenCalledTimes(1);
    jest.useRealTimers();
  });

  test('marks an in-progress song only after 30 seconds of playback', () => {
    expect(shouldMarkCurrentPlayed('song-a', 'song-a', 29_999)).toBe(false);
    expect(shouldMarkCurrentPlayed('song-a', 'song-a', 30_000)).toBe(true);
    expect(shouldMarkCurrentPlayed('song-b', 'song-a', 60_000)).toBe(false);
  });

  test('counts playing tick deltas and ignores paused time and seek jumps', () => {
    expect(accumulatePlayTime(10_000, 1_000, true)).toBe(11_000);
    expect(accumulatePlayTime(10_000, 5_000, true)).toBe(10_000);
    expect(accumulatePlayTime(10_000, 1_000, false)).toBe(10_000);
  });
});


describe('partner away notice (QA-P2-106)', () => {
  it('only shows once a shared start happened in this session', () => {
    expect(shouldShowPartnerAwayNotice(true, 's1', null)).toBe(false);
    expect(shouldShowPartnerAwayNotice(true, 's1', 's0')).toBe(false);
    expect(shouldShowPartnerAwayNotice(true, 's1', 's1')).toBe(true);
    expect(shouldShowPartnerAwayNotice(false, 's1', 's1')).toBe(false);
  });
});

describe('Listen together recovery (P2-124 to P2-128)', () => {
  const control = { action: 'start' as const, queueId: 'q1', videoId: 'v', positionMs: 0, playing: true, at: 1000, sentAt: 900, by: 'a' };
  const snapshot = { sessionId: 's', queueId: 'q1', videoId: 'v', positionMs: 40_000 };

  test('reconnects once per offline to online change, only when needed', () => {
    expect(isNetOnline({ isConnected: true, isInternetReachable: null })).toBe(true);
    expect(isNetOnline({ isConnected: true, isInternetReachable: false })).toBe(false);
    expect(shouldReconnectOnline(false, true, false, false, false)).toBe(true);
    expect(shouldReconnectOnline(null, true, false, false, false)).toBe(false);
    expect(shouldReconnectOnline(true, true, false, false, false)).toBe(false);
    expect(shouldReconnectOnline(false, true, true, false, false)).toBe(false);
    expect(shouldReconnectOnline(false, true, false, true, false)).toBe(false);
    expect(shouldReconnectOnline(false, true, false, false, true)).toBe(false);
  });

  test('knows when a shared start exists and when the partner is waiting to resume', () => {
    expect(hasSharedStartFor('s', 's', null)).toBe(true);
    expect(hasSharedStartFor('s', null, 's')).toBe(true);
    expect(hasSharedStartFor(null, null, null)).toBe(false);
    expect(partnerCameBackReady('here', 'ready', true)).toBe(true);
    expect(partnerCameBackReady(null, 'ready', true)).toBe(true);
    expect(partnerCameBackReady('ready', 'ready', true)).toBe(false);
    expect(partnerCameBackReady('here', 'ready', false)).toBe(false);
  });

  test('validates snapshots and requests, with or without the new fields', () => {
    expect(parseRoomSnapshot(snapshot)).toEqual(snapshot);
    expect(parseRoomSnapshot({ ...snapshot, playedMs: 31_000, playing: true })).toBeTruthy();
    expect(parseRoomSnapshot({ ...snapshot, playedMs: '31000' })).toBeNull();
    expect(parseRoomSnapshot({ ...snapshot, playedMs: -1 })).toBeNull();
    expect(parseRoomSnapshot(null)).toBeNull();
    expect(isSnapshotRequest({ sessionId: 's', by: 'b' }, 's', 'b')).toBe(true);
    expect(isSnapshotRequest({ sessionId: 'other', by: 'b' }, 's', 'b')).toBe(false);
    expect(isSnapshotRequest({ sessionId: 's', by: 'x' }, 's', 'b')).toBe(false);
  });

  test('keeps the larger listened time for the same song', () => {
    expect(mergePlayedMs('q1', 5000, 'q1', 40_000)).toBe(40_000);
    expect(mergePlayedMs('q1', 50_000, 'q1', 40_000)).toBe(50_000);
    expect(mergePlayedMs('q0', 50_000, 'q1', undefined)).toBe(0);
  });

  test('does not restart or re-cue a phone that already shares the song', () => {
    expect(shouldRejectFreshStart(control, true, 'q1')).toBe(true);
    expect(shouldRejectFreshStart(control, false, 'q1')).toBe(false);
    expect(shouldRejectFreshStart(control, true, 'q2')).toBe(false);
    expect(shouldAdoptSnapshot(true, false)).toBe(false);
    expect(shouldAdoptSnapshot(true, true)).toBe(true);
    expect(shouldAdoptSnapshot(false, false)).toBe(true);
    expect(shouldAdoptSnapshot(true, true, true)).toBe(false);
    expect(shouldCueAdoptedSnapshot(true, true)).toBe(false);
    expect(shouldCueAdoptedSnapshot(true, false)).toBe(true);
    expect(shouldCueAdoptedSnapshot(false, true)).toBe(true);
  });

  test('resumes from whichever of the control and the snapshot is newer', () => {
    expect(resumePositionMs(null, snapshot, 5000, 'q1', 0, 9000)).toBe(40_000);
    expect(resumePositionMs(control, { ...snapshot, playing: true }, 5000, 'q1', 0, 9000)).toBe(44_000);
    expect(resumePositionMs({ ...control, sentAt: 6000 }, snapshot, 5000, 'q1', 0, 9000)).toBe(8000);
    expect(resumePositionMs(null, null, 0, 'q1', 123, 9000)).toBe(123);
  });
});

describe('position after a paused control (P2-128)', () => {
  const paused = { action: 'seek' as const, queueId: 'q1', videoId: 'v', positionMs: 425_000, playing: false, at: 0, sentAt: 0, by: 'a' };

  test('takes the position from a paused seek or a pause of the current song', () => {
    expect(pausedControlPositionMs(paused, 'q1', false)).toBe(425_000);
    expect(pausedControlPositionMs({ ...paused, action: 'pause' }, 'q1', false)).toBe(425_000);
  });

  test('keeps the local position for a playing control, another song or an own buffering pause', () => {
    expect(pausedControlPositionMs({ ...paused, action: 'play', playing: true }, 'q1', false)).toBeNull();
    expect(pausedControlPositionMs({ ...paused, playing: true }, 'q1', false)).toBeNull();
    expect(pausedControlPositionMs(paused, 'q2', false)).toBeNull();
    expect(pausedControlPositionMs({ ...paused, action: 'pause', reason: 'buffering' }, 'q1', true)).toBeNull();
  });
});

describe('buffering toast and absent partner (P2-129, P2-130)', () => {
  test('names the partner only when the buffering is not ours', () => {
    expect(isOwnBufferingToast(true, false)).toBe(true);
    expect(isOwnBufferingToast(false, true)).toBe(true);
    expect(isOwnBufferingToast(false, false)).toBe(false);
  });

  test('is in sync only with a present partner', () => {
    expect(roomPresenceStatus(true, 'ready')).toBe('inSync');
    expect(roomPresenceStatus(false, 'here')).toBe('here');
    expect(roomPresenceStatus(true, null)).toBe('absent');
    expect(roomPresenceStatus(true, 'away')).toBe('absent');
  });

  test('pauses after the grace period only for a vanished partner while this phone plays and is connected', () => {
    expect(PARTNER_ABSENT_GRACE_MS).toBe(8000);
    expect(shouldPauseForAbsentPartner(null, true, true, true)).toBe(true);
    expect(shouldPauseForAbsentPartner('here', true, true, true)).toBe(false);
    expect(shouldPauseForAbsentPartner('away', true, true, true)).toBe(true);
    expect(shouldPauseForAbsentPartner('ready', true, true, true)).toBe(false);
    expect(shouldPauseForAbsentPartner(null, false, true, true)).toBe(false);
    expect(shouldPauseForAbsentPartner(null, true, false, true)).toBe(false);
    expect(shouldPauseForAbsentPartner(null, true, true, false)).toBe(false);
    expect(absentPausePositionMs(90_000, false)).toBe(90_000);
    expect(absentPausePositionMs(90_000, true)).toBe(88_000);
  });
});

describe('native player controls (P2-131)', () => {
  const pause = { action: 'pause' as const, queueId: 'q1', videoId: 'v', positionMs: 100_000, playing: false, at: 0, sentAt: 0, by: 'a' };

  test('does not command the player that made the change', () => {
    expect(shouldCommandLocalPlayer(true)).toBe(false);
    expect(shouldCommandLocalPlayer(false)).toBe(true);
  });

  test('seeks only for a remote pause of this song that is far from the local picture', () => {
    expect(shouldSeekOnRemotePause(pause, false, 'q1', 10_000, false)).toBe(true);
    expect(shouldSeekOnRemotePause(pause, false, 'q1', 99_000, false)).toBe(false);
    expect(shouldSeekOnRemotePause(pause, true, 'q1', 10_000, false)).toBe(false);
    expect(shouldSeekOnRemotePause(pause, false, 'q2', 10_000, false)).toBe(false);
    expect(shouldSeekOnRemotePause(pause, false, 'q1', 10_000, true)).toBe(false);
    expect(shouldSeekOnRemotePause({ ...pause, action: 'seek' }, false, 'q1', 10_000, false)).toBe(false);
  });
});

describe('rejoin gate and away partner', () => {
  test('nothing starts on its own while waiting to tap ready, except a new shared start', () => {
    expect(mayAutoPlay(true, false)).toBe(true);
    expect(mayAutoPlay(true, true)).toBe(false);
    expect(mayAutoPlay(true, true, 'seek')).toBe(false);
    expect(mayAutoPlay(true, true, 'next')).toBe(false);
    expect(mayAutoPlay(true, true, 'start')).toBe(true);
    expect(mayAutoPlay(false, false)).toBe(false);
  });

  test('an away partner counts as missing, so the grace timer still pauses', () => {
    jest.useFakeTimers();
    expect(isPartnerMissing(null)).toBe(true);
    expect(isPartnerMissing('away')).toBe(true);
    expect(isPartnerMissing('here')).toBe(false);
    expect(isPartnerMissing('ready')).toBe(false);
    const pause = jest.fn();
    setTimeout(() => { if (shouldPauseForAbsentPartner('away', true, true, true)) pause(); }, PARTNER_ABSENT_GRACE_MS);
    jest.advanceTimersByTime(PARTNER_ABSENT_GRACE_MS);
    expect(pause).toHaveBeenCalledTimes(1);
    jest.useRealTimers();
  });
});

describe('waiting for the partner’s ready tap (QA-P2-389)', () => {
  const ctl = (over: Partial<Ctl>): Ctl => ({ action: 'start', queueId: 'q1', videoId: 'v1', positionMs: 0, playing: true, at: 4000, by: 'me', sentAt: 1000, sessionId: 's1', ...over });
  test('a song picked by the ready tap waits until a start comes', () => {
    expect(isWaitingForStart(true, null, 's1')).toBe(true);
    expect(isWaitingForStart(true, ctl({}), 's1')).toBe(false);
    expect(isWaitingForStart(false, null, 's1')).toBe(false);
  });
  test('a paused, moved or resumed song is not waiting', () => {
    for (const action of ['play', 'pause', 'seek', 'next'] as const) expect(isWaitingForStart(true, ctl({ action, playing: action !== 'pause' }), 's1')).toBe(false);
    expect(isWaitingForStart(true, ctl({ action: 'pause', playing: false, reason: 'buffering' }), 's1')).toBe(false);
  });
  test('after the queue ran out, or in a new session, the next song waits again', () => {
    expect(isWaitingForStart(true, ctl({ action: 'skip', playing: false, reason: 'ended' }), 's1')).toBe(true);
    expect(isWaitingForStart(true, ctl({}), 's2')).toBe(true);
  });
});
