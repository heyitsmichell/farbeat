import type { Ctl } from './listenSync';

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
