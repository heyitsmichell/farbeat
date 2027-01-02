import { expectedPositionMs, type Ctl } from './listenSync';

export type CtlDraft = Omit<Ctl, 'sentAt'>;
export type BufferReadySignal = { sessionId: string; queueId: string; videoId: string; positionMs: number; by: string };

export function stampCtl(draft: CtlDraft, serverNowMs: number): Ctl {
  return { ...draft, sentAt: serverNowMs };
}

export function stopsRoom(ctl: Ctl): boolean {
  return ctl.action === 'skip' && !ctl.playing;
}

export function nativeStateAction(state: string): 'play' | 'pause' | null {
  return state === 'playing' ? 'play' : state === 'paused' ? 'pause' : null;
}

export function shouldMirrorPlayerState(
  state: string,
  ready: boolean,
  sameTrack: boolean,
  controlPlaying: boolean,
  suppressUntilMs: number,
  nowMs: number,
): boolean {
  if (!ready || !sameTrack || (state !== 'playing' && state !== 'paused')) return false;
  const matchesControl = (state === 'playing') === controlPlaying;
  return !(matchesControl && nowMs < suppressUntilMs);
}

export function shouldCancelUnconfirmedStart(action: Ctl['action'], attemptIsCurrent: boolean, ownsStart: boolean, keyMatches: boolean): boolean {
  return action === 'start' && attemptIsCurrent && ownsStart && keyMatches;
}

export function canAdvanceAfterQueueRefresh(status: string | undefined, hasFreshQueue: boolean): boolean {
  return status === 'success' && hasFreshQueue;
}

export function canCorrectDrift(control: Ctl | null, currentQueueId: string | null, serverNowMs: number): boolean {
  return !!control?.playing && controlMatchesCurrentTrack(control.queueId, currentQueueId) && controlDelayMs(control.at, serverNowMs) <= 20;
}

export function shouldExpireReadyForEmptyQueue(queueLength: number, hasSharedStart: boolean, localIsReady: boolean): boolean {
  return queueLength === 0 && !hasSharedStart && localIsReady;
}

export function seekPlaysAfter(ctl: Ctl): boolean {
  return ctl.action === 'seek' && ctl.playing;
}

export function canUseTransport(sessionId: string | null, startedSessionId: string | null): boolean {
  return !!sessionId && sessionId === startedSessionId;
}

// QA-P2-106: the session row opens with the room, so "partner left, music paused" only applies once a shared start happened.
export function shouldShowPartnerAwayNotice(partnerAway: boolean, sessionId: string | null, startedSessionId: string | null): boolean {
  return partnerAway && canUseTransport(sessionId, startedSessionId);
}

export function shouldResetForPreStartPause(action: Ctl['action'], sessionId: string | null, startedSessionId: string | null): boolean {
  return action === 'pause' && !canUseTransport(sessionId, startedSessionId);
}

export function shouldIgnoreRemoteBufferPause(reason: Ctl['reason'] | undefined, ownBufferOutstanding: boolean): boolean {
  return reason === 'buffering' && ownBufferOutstanding;
}

export function isListenElectedSender(myId: string, partnerId: string): boolean {
  return !!myId && !!partnerId && myId < partnerId;
}

export function shouldSignalBufferReady(playerState: string, bufferPauseOutstanding: boolean): boolean {
  return bufferPauseOutstanding && (playerState === 'playing' || playerState === 'paused');
}

export function shouldResumeAfterBufferReady(
  control: Ctl | null,
  ready: BufferReadySignal,
  sessionId: string | null,
  startedSessionId: string | null,
  currentQueueId: string | null,
  currentVideoId: string | null,
  electedSender: boolean,
): boolean {
  return electedSender
    && canUseTransport(sessionId, startedSessionId)
    && ready.sessionId === sessionId
    && ready.queueId === currentQueueId
    && ready.videoId === currentVideoId
    && Number.isFinite(ready.positionMs)
    && ready.positionMs >= 0
    && !!control
    && control.action === 'pause'
    && control.reason === 'buffering'
    && !control.playing
    && control.queueId === ready.queueId
    && control.videoId === ready.videoId;
}

export function shouldSeekForResume(actualMs: number, expectedMs: number, toleranceMs = 1500): boolean {
  return Math.abs(actualMs - expectedMs) > toleranceMs;
}

export function controlSendSucceeded(status: string): boolean {
  return status === 'ok';
}

export function applyControlBeforeSend(action: Ctl['action'], waitForAck = false): boolean {
  return action !== 'start' && !waitForAck;
}

export function controlMatchesCurrentTrack(controlQueueId: string | null | undefined, currentQueueId: string | null): boolean {
  return !!controlQueueId && controlQueueId === currentQueueId;
}

export function isLatestControl(latest: Ctl | null, control: Ctl): boolean {
  return !!latest
    && latest.sentAt === control.sentAt
    && latest.by === control.by
    && latest.action === control.action
    && latest.queueId === control.queueId
    && latest.videoId === control.videoId
    && latest.at === control.at
    && latest.positionMs === control.positionMs
    && latest.playing === control.playing
    && latest.reason === control.reason;
}

export function shouldResumeAfterRejoin(hasSharedStart: boolean, bothAreReady: boolean, rejoinPending: boolean): boolean {
  return hasSharedStart && bothAreReady && rejoinPending;
}

export function controlChangesTrack(currentQueueId: string | null, controlQueueId: string): boolean {
  return currentQueueId !== controlQueueId;
}

export function canPlayInRoom(focused: boolean, appActive: boolean): boolean {
  return focused && appActive;
}

export function canMirrorPlayerPlay(sessionId: string | null, startedSessionId: string | null, needsRejoin: boolean, partnerNeedsRejoin: boolean, focused: boolean, appActive: boolean): boolean {
  return canUseTransport(sessionId, startedSessionId) && !needsRejoin && !partnerNeedsRejoin && canPlayInRoom(focused, appActive);
}

export function controlDelayMs(atMs: number, serverNowMs: number): number {
  return Math.max(0, atMs - serverNowMs);
}

export function playerEventMatchesTrack(eventVideoId: string | undefined, currentVideoId: string | null): boolean {
  return eventVideoId === undefined || eventVideoId === currentVideoId;
}

export function playerErrorMatchesTrack(eventVideoId: string | undefined, currentVideoId: string | null): boolean {
  return !!eventVideoId && eventVideoId === currentVideoId;
}

export function initialPresenceState(focused: boolean, active: boolean): 'here' | 'away' {
  return focused && active ? 'here' : 'away';
}

export function isCurrentAttempt(currentAttempt: number, attempt: number): boolean {
  return currentAttempt === attempt;
}

export function shouldCancelStartForAway(control: Ctl | null, hasStarted: boolean, serverNowMs: number): boolean {
  return !!control && control.action === 'start' && !hasStarted && serverNowMs < control.at;
}

export function belongsToSession(eventSessionId: string | null | undefined, activeSessionId: string | null): boolean {
  return !!eventSessionId && eventSessionId === activeSessionId;
}

export type DeferredLoad = { videoId: string; positionMs: number; play: boolean };

export function mergePendingQueueControl(pending: Ctl | null, next: Ctl): Ctl | null {
  return pending?.queueId === next.queueId ? next : null;
}

export function updateDeferredLoadForControl(load: DeferredLoad | null, ctl: Ctl): DeferredLoad | null {
  if (!load || load.videoId !== ctl.videoId || !['play', 'pause', 'seek'].includes(ctl.action)) return load;
  return { ...load, positionMs: ctl.positionMs, play: ctl.action === 'play' || (ctl.action === 'seek' && ctl.playing) };
}

export function trackChanged(previousId: string | null, nextId: string | null): boolean {
  return previousId !== nextId;
}

export function clearTimerOnTrackChange(ref: TimerRef, previousId: string | null, nextId: string | null): boolean {
  if (!trackChanged(previousId, nextId)) return false;
  clearTimerRef(ref);
  return true;
}

export function shouldMarkCurrentPlayed(currentId: string | null, playedId: string | null, elapsedMs: number): boolean {
  return !!currentId && currentId === playedId && elapsedMs >= 30_000;
}

export function accumulatePlayTime(totalMs: number, positionDeltaMs: number, wasPlaying: boolean, maxTickDeltaMs = 2500): number {
  if (!wasPlaying || positionDeltaMs <= 0 || positionDeltaMs > maxTickDeltaMs) return totalMs;
  return totalMs + positionDeltaMs;
}

export type TimerRef = { current: ReturnType<typeof setTimeout> | null };

export function clearTimerRef(ref: TimerRef): void {
  if (ref.current) { clearTimeout(ref.current); ref.current = null; }
}

// QA-P2-108: a false 101/150 from one phone's WebView must not empty the shared queue.
export const BLOCKED_ERROR_WINDOW_MS = 60_000;
export type BlockedErrorEntry = { trackId: string; at: number };
export type BlockedErrorDecision = 'retry' | 'mark_blocked' | 'player_broken';
// `history` holds the earlier blocked-type errors on this phone (not including the one being decided).
export function blockedErrorDecision(history: BlockedErrorEntry[], trackId: string, now: number, windowMs = BLOCKED_ERROR_WINDOW_MS): BlockedErrorDecision {
  const recent = history.filter((entry) => now - entry.at <= windowMs);
  if (recent.some((entry) => entry.trackId !== trackId)) return 'player_broken';
  return recent.some((entry) => entry.trackId === trackId) ? 'mark_blocked' : 'retry';
}

export function shouldRefetchQueueForControl(action: Ctl['action'], reason: Ctl['reason'] | undefined): boolean {
  return (action === 'next' || action === 'skip') && reason === 'blocked';
}

// QA-P2-109: a Now playing view with no shared start, no ready tap and no live countdown is leftover from an interrupted start.
export function isStaleNowPlaying(hasCurrent: boolean, hasSharedStart: boolean, localIsReady: boolean, control: Ctl | null, serverNowMs: number, partnerState: string | null): boolean {
  if (!hasCurrent || hasSharedStart || localIsReady || partnerState !== 'here') return false;
  return !(control && control.action === 'start' && serverNowMs < control.at + 1000);
}

// QA-P2-389: one person tapped I’m ready and no start has come yet (a control that ended the room doesn't count).
export function isWaitingForStart(hasCurrent: boolean, control: Ctl | null, sessionId: string | null): boolean {
  if (!hasCurrent) return false;
  return !control || stopsRoom(control) || !ctlBelongsToSession(control.sessionId, sessionId);
}

// QA-P2-108: oEmbed decides whether a 101/150 is a real block or this phone's player failing.
export type BlockedVerification = 'block' | 'player_failed' | 'unknown';
export function oembedStatusDecision(status: number | null): BlockedVerification {
  if (status === null) return 'unknown';
  if (status === 401 || status === 403 || status === 404) return 'block';
  if (status >= 200 && status < 300) return 'player_failed';
  return 'unknown';
}

// QA-P2-109: a countdown must not carry a phone into Now playing alone.
export function shouldCancelStartForPartnerNotReady(control: Ctl | null, hasStarted: boolean, serverNowMs: number, partnerState: string | null): boolean {
  return !!control && control.action === 'start' && !hasStarted && serverNowMs < control.at + 1000 && partnerState !== 'ready' && partnerState !== 'playing' && partnerState !== 'buffering';
}
export function canAcceptRemoteStart(channelConnected: boolean, localIsReady: boolean, partnerState: string | null): boolean {
  return channelConnected && localIsReady && !!partnerState && partnerState !== 'away';
}

export function ctlBelongsToSession(ctlSessionId: string | null | undefined, currentSessionId: string | null | undefined): boolean {
  if (!ctlSessionId || !currentSessionId) return true;
  return ctlSessionId === currentSessionId;
}

// QA-P2-124: reconnect once when the phone comes back online, never on top of a running attempt.
export function isNetOnline(state: { isConnected: boolean | null; isInternetReachable?: boolean | null }): boolean {
  return state.isConnected === true && state.isInternetReachable !== false;
}

export function shouldReconnectOnline(wasOnline: boolean | null, online: boolean, connected: boolean, inFlight: boolean, sessionOver: boolean): boolean {
  return wasOnline === false && online && !connected && !inFlight && !sessionOver;
}

export function hasSharedStartFor(sessionId: string | null, sharedSessionId: string | null, startedSessionId: string | null): boolean {
  return !!sessionId && (sessionId === sharedSessionId || sessionId === startedSessionId);
}

// QA-P2-124: a partner who tracks 'ready' again after a shared start has come back and is waiting to resume.
export function partnerCameBackReady(previousState: string | null, nextState: string | null, hasSharedStart: boolean): boolean {
  return hasSharedStart && nextState === 'ready' && previousState !== 'ready';
}

export type RoomSnapshot = { sessionId: string; queueId: string; videoId: string; positionMs: number; playing?: boolean; playedMs?: number; rejectsStartAt?: number };

const optionalNumber = (value: unknown) => value === undefined || (typeof value === 'number' && Number.isFinite(value) && value >= 0);

export function parseRoomSnapshot(payload: unknown): RoomSnapshot | null {
  const s = payload as Partial<RoomSnapshot> | null;
  if (!s || typeof s.sessionId !== 'string' || typeof s.queueId !== 'string' || typeof s.videoId !== 'string' || typeof s.positionMs !== 'number' || !Number.isFinite(s.positionMs)) return null;
  if (!optionalNumber(s.playedMs) || !optionalNumber(s.rejectsStartAt) || (s.playing !== undefined && typeof s.playing !== 'boolean')) return null;
  return s as RoomSnapshot;
}

export function isSnapshotRequest(payload: unknown, sessionId: string | null, partnerId: string): boolean {
  const request = payload as { sessionId?: unknown; by?: unknown } | null;
  return !!request && !!sessionId && request.sessionId === sessionId && !!partnerId && request.by === partnerId;
}

// A phone that is already in step with the shared start must not be re-cued by the other phone's snapshot.
export function shouldAdoptSnapshot(hasSharedStart: boolean, rejoinPending: boolean, resumeInFlight = false): boolean {
  return !resumeInFlight && (!hasSharedStart || rejoinPending);
}

// QA-P2-125: "I'm ready" already cued this song and the resume carries the position, so do not cue it again.
export function shouldCueAdoptedSnapshot(readyTapped: boolean, sameSong: boolean): boolean {
  return !(readyTapped && sameSong);
}

// QA-P2-127: listened time is per phone; keep the larger of the two for the same song.
export function mergePlayedMs(trackId: string | null, localMs: number, itemId: string, remoteMs: number | undefined): number {
  return Math.max(trackId === itemId ? localMs : 0, remoteMs ?? 0);
}

// QA-P2-128: a fresh 'start' for the song this phone is already sharing would jump both back to 0.
export function shouldRejectFreshStart(ctl: Ctl, hasSharedStart: boolean, currentQueueId: string | null): boolean {
  return ctl.action === 'start' && hasSharedStart && ctl.queueId === currentQueueId;
}

export function resumePositionMs(latest: Ctl | null, adopted: RoomSnapshot | null, adoptedAtMs: number, queueId: string, playerPosMs: number, serverNowMs: number): number {
  const control = latest?.queueId === queueId ? latest : null;
  if (adopted?.queueId === queueId && (!control || adoptedAtMs > control.sentAt)) {
    return adopted.positionMs + (adopted.playing ? Math.max(0, serverNowMs - adoptedAtMs) : 0);
  }
  return control ? expectedPositionMs(control, serverNowMs) : playerPosMs;
}

// QA-P2-128: no tick runs while paused, so a paused control is the only source of the new position. Null keeps the local one.
export function pausedControlPositionMs(ctl: Ctl, currentQueueId: string | null, keepBufferingPlayer: boolean): number | null {
  if (keepBufferingPlayer || ctl.queueId !== currentQueueId || (ctl.action !== 'pause' && ctl.playing)) return null;
  return ctl.positionMs;
}

// QA-P2-129: a buffering pause that is ours, or only an echo of ours, must not blame the partner.
export function isOwnBufferingToast(local: boolean, ownBufferOutstanding: boolean): boolean {
  return local || ownBufferOutstanding;
}

// QA-P2-130: "In sync" needs both playing music and a partner who is actually there.
export function roomPresenceStatus(isPlaying: boolean, partnerState: string | null): 'inSync' | 'here' | 'absent' {
  if (!partnerState || partnerState === 'away') return 'absent';
  return isPlaying ? 'inSync' : 'here';
}

// A force-closed or offline partner cannot send 'left'. Sync can be briefly empty, hence the grace period.
export const PARTNER_ABSENT_GRACE_MS = 8000;
export function shouldPauseForAbsentPartner(partnerState: string | null, hasSharedStart: boolean, roomPlaying: boolean, channelConnected: boolean): boolean {
  return isPartnerMissing(partnerState) && hasSharedStart && roomPlaying && channelConnected;
}

// Paused just before the end after a held advance, so the resume ends the song again and then moves on.
export function absentPausePositionMs(playerPosMs: number, songEnded: boolean): number {
  return songEnded ? Math.max(0, playerPosMs - 2000) : playerPosMs;
}

// QA-P2-131: what the native player just did is already in effect; commanding it again breaks a scrub in progress.
export function shouldCommandLocalPlayer(fromPlayer: boolean): boolean {
  return !fromPlayer;
}

// A remote pause after a jump must also move this phone's paused picture.
export function shouldSeekOnRemotePause(ctl: Ctl, local: boolean, currentQueueId: string | null, playerPosMs: number, keepBufferingPlayer: boolean): boolean {
  return !local && !keepBufferingPlayer && ctl.action === 'pause' && ctl.queueId === currentQueueId && Math.abs(playerPosMs - ctl.positionMs) > 1500;
}

// A partner tracked as 'away' is as absent as one who dropped out of presence.
export function isPartnerMissing(partnerState: string | null): boolean {
  return partnerState === null || partnerState === 'away';
}

// While this phone waits for "I'm ready" nothing may start playback on its own. A new shared 'start' is exempt.
export function mayAutoPlay(wantsPlay: boolean, rejoinPending: boolean, action?: Ctl['action']): boolean {
  return wantsPlay && (!rejoinPending || action === 'start');
}
