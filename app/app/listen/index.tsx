import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useKeepAwake } from 'expo-keep-awake';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { RoomQueue } from '../../src/components/listen/RoomQueue';
import { SessionEnded } from '../../src/components/listen/SessionEnded';
import { JamSheet } from '../../src/components/listen/JamSheet';
import { AddSongPanel } from '../../src/components/listen/AddSongPanel';
import { YouTubeRoomPlayer, type PlayerEvent, type YouTubeRoomPlayerHandle } from '../../src/components/listen/YouTubeRoomPlayer';
import { Button, Card, H1, PressableScale, Screen, Body } from '../../src/ui';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii, spacing } from '../../src/theme/tokens';
import { useT } from '../../src/i18n';
import { useAuth, useMyCouple } from '../../src/lib/AppProvider';
import { useListenDate, useListenQueue, listenQk } from '../../src/lib/listenHooks';
import { endListen, listenClock, listenHeart, listenMark, startListen } from '../../src/lib/listenApi';
import { friendlyError } from '../../src/lib/errors';
import type { ListenEnded, ListenQueueItem, ListenRoomData } from '../../src/lib/listen';
import { useFold } from '../../src/lib/useFold';
import { supabase } from '../../src/lib/supabase';
import { onCoupleEvent } from '../../src/sync/realtime';
import { accumulatePlayTime, applyControlBeforeSend, canAdvanceAfterQueueRefresh, canCorrectDrift, canMirrorPlayerPlay, canPlayInRoom, canUseTransport, clearTimerOnTrackChange, clearTimerRef, controlChangesTrack, controlDelayMs, controlMatchesCurrentTrack, controlSendSucceeded, initialPresenceState, isCurrentAttempt, isLatestControl, belongsToSession, mergePendingQueueControl, nativeStateAction, playerErrorMatchesTrack, playerEventMatchesTrack, shouldCancelStartForAway, shouldCancelUnconfirmedStart, shouldExpireReadyForEmptyQueue, shouldIgnoreRemoteBufferPause, shouldMarkCurrentPlayed, shouldMirrorPlayerState, shouldResetForPreStartPause, shouldResumeAfterRejoin, shouldSeekForResume, stampCtl, stopsRoom, updateDeferredLoadForControl, type CtlDraft } from '../../src/lib/listenRoomLogic';
import { clockOffset, COUNTDOWN_MS, driftAction, expectedPositionMs, newerCtl, bothReady, youtubeVideoId, type ClockSample, type Ctl, type Presence } from '../../src/lib/listenSync';
import { useQueryClient } from '@tanstack/react-query';
import { useProGate } from '../../src/components/ProMomentSheet';

type FloatingHeart = { id: number; by: string };
type RoomSnapshot = { sessionId: string; queueId: string; videoId: string; positionMs: number };

function ListenKeepAwake() {
  useKeepAwake();
  return null;
}

export default function ListenRoom() {
  const { c } = useTheme(); const t = useT(); const router = useRouter(); const { width, height } = useWindowDimensions(); const fold = useFold();
  const { data: pair } = useMyCouple(); const { session: authSession } = useAuth(); const myId = authSession?.user.id ?? ''; const coupleId = pair?.couple.id; const partner = pair?.partner; const partnerId = partner?.id ?? '';
  const partnerName = partner?.display_name?.trim() || null; const queueQuery = useListenQueue(); const dateQuery = useListenDate(); const qc = useQueryClient(); const gate = useProGate();
  const queue = queueQuery.data?.items ?? []; const nextPick = queueQuery.data?.nextPick ?? null;
  const [sessionId, setSessionId] = useState<string | null>(null); const [summary, setSummary] = useState<ListenEnded | null>(null); const [error, setError] = useState<string | null>(null); const [initFailed, setInitFailed] = useState(false); const [initAttempt, setInitAttempt] = useState(0);
  const [channelConnected, setChannelConnected] = useState(false);
  const [ctl, setCtl] = useState<Ctl | null>(null); const [localReady, setLocalReady] = useState(false); const [countdown, setCountdown] = useState<number | null>(null);
  const [current, setCurrent] = useState<ListenQueueItem | null>(null); const [isPlaying, setIsPlaying] = useState(false); const [playerPos, setPlayerPos] = useState(0);
  const [needsReady, setNeedsReady] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [partnerPresence, setPartnerPresence] = useState<Presence | null>(null); const [hearts, setHearts] = useState<FloatingHeart[]>([]); const [toast, setToastState] = useState<string | null>(null);
  const [roomFocused, setRoomFocused] = useState(false); const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  const [playerLoadFailed, setPlayerLoadFailed] = useState(false);
  const [jamOpen, setJamOpen] = useState(false);
  const player = useRef<YouTubeRoomPlayerHandle>(null); const listenChannel = useRef<any>(null); const coupleOff = useRef<(() => void) | null>(null); const sessionRef = useRef<string | null>(null);
  const focusedRef = useRef(false); const appActiveRef = useRef(AppState.currentState === 'active');
  const awayRef = useRef(false); const needsRejoinRef = useRef(false); const partnerNeedsRejoinRef = useRef(false); const partnerLeftRef = useRef(false);
  const presenceAttemptRef = useRef(0); const startAttemptRef = useRef(0); const activeStartAttemptRef = useRef<number | null>(null); const rejoinAttemptRef = useRef(0); const lastSnapshotKeyRef = useRef<string | null>(null); const toastAttemptRef = useRef(0); const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const offsetRef = useRef(0); const ctlRef = useRef<Ctl | null>(null); const localPresenceRef = useRef<Presence | null>(null); const partnerPresenceRef = useRef<Presence | null>(null);
  const partnerIdRef = useRef(partnerId); partnerIdRef.current = partnerId;
  const ctlTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const playerPosRef = useRef(0); const currentRef = useRef<ListenQueueItem | null>(null); const suppressStateUntilRef = useRef(0); const readyByTapRef = useRef(false);
  const playerReadyRef = useRef(false); const pendingLoadRef = useRef<{ videoId: string; positionMs: number; play: boolean } | null>(null); const startSentRef = useRef<string | null>(null);
  const pendingQueueCtlRef = useRef<Ctl | null>(null); const startedPlaybackSessionRef = useRef<string | null>(null); const endedSessionRef = useRef<string | null>(null);
  const sharedPlaybackSessionRef = useRef<string | null>(null); const readyAttemptRef = useRef(0); const rejoinInFlightRef = useRef(false);
  const queueRef = useRef(queue); queueRef.current = queue; const pendingSnapshotRef = useRef<RoomSnapshot | null>(null); const adoptedSnapshotRef = useRef<RoomSnapshot | null>(null); const adoptSnapshotRef = useRef<(snapshot: RoomSnapshot) => void>(() => {});
  const lastDriftRef = useRef(0); const bufferingTimer = useRef<ReturnType<typeof setTimeout> | null>(null); const bufferPausedRef = useRef(false); const playerBufferingRef = useRef(false); const playedItemRef = useRef<string | null>(null); const startedRef = useRef<string | null>(null);
  const elapsedTrackRef = useRef<string | null>(null); const playedMsRef = useRef(0); const lastTickPositionRef = useRef<number | null>(null); const actuallyPlayingRef = useRef(false);
  const applyCtlRef = useRef<(next: Ctl, local?: boolean, replayPending?: boolean) => void>(() => {}); const runPlaybackRef = useRef<(next: Ctl) => void>(() => {}); const maybeStartRef = useRef<() => void>(() => {}); const updateQueueRef = useRef<() => void>(() => {}); const leaveRef = useRef<() => void>(() => {});
  const endTransitionRef = useRef<(ended: ListenEnded) => void>(() => {});
  const isWide = width >= 840; const playerWidth = Math.max(200, Math.round(isWide ? (width / 2 - spacing.xl) : fold.tabletop ? Math.min(width - spacing.lg * 2, (height * 0.46) * 16 / 9) : width - spacing.lg * 2));
  const playerHeight = Math.max(200, Math.round(playerWidth * 9 / 16));
  const playerLayoutRef = useRef(`${isWide}:${fold.tabletop}`);
  const serverNow = useCallback(() => Date.now() + offsetRef.current, []);

  useEffect(() => { currentRef.current = current; }, [current]);
  useEffect(() => { if (!current) { playerReadyRef.current = false; pendingLoadRef.current = null; } }, [current]);
  useEffect(() => { playerPosRef.current = playerPos; }, [playerPos]);
  useEffect(() => { sessionRef.current = sessionId; }, [sessionId]);
  useEffect(() => { ctlRef.current = ctl; }, [ctl]);
  useEffect(() => { partnerPresenceRef.current = partnerPresence; }, [partnerPresence]);
  useEffect(() => () => { clearTimerRef(ctlTimerRef); clearTimerRef(bufferingTimer); clearTimerRef(toastTimerRef); pendingLoadRef.current = null; }, []);
  useEffect(() => {
    const layout = `${isWide}:${fold.tabletop}`;
    if (playerLayoutRef.current !== layout) {
      playerLayoutRef.current = layout;
      const item = currentRef.current;
      if (item) {
        const latest = ctlRef.current;
        playerReadyRef.current = false;
        const applies = controlMatchesCurrentTrack(latest?.queueId, item.id);
        const canResume = !!latest?.playing && applies && canPlayInRoom(focusedRef.current, appActiveRef.current)
          && (latest.action === 'start' || canUseTransport(sessionRef.current, startedPlaybackSessionRef.current));
        pendingLoadRef.current = {
          videoId: item.video_id,
          positionMs: canResume && latest ? expectedPositionMs(latest, serverNow()) : playerPosRef.current,
          play: canResume,
        };
      }
    }
  }, [fold.tabletop, isWide, serverNow]);

  const setToast = useCallback((message: string | null) => {
    toastAttemptRef.current += 1;
    setToastState(message);
    if (toastTimerRef.current) { clearTimeout(toastTimerRef.current); toastTimerRef.current = null; }
    return toastAttemptRef.current;
  }, []);

  const updateQueue = useCallback(() => { if (coupleId) void qc.invalidateQueries({ queryKey: listenQk.queue }); }, [coupleId, qc]);
  const sessionEnded = () => !!endedSessionRef.current && endedSessionRef.current === sessionRef.current;
  const resetBeforeSharedStart = useCallback((publishHere = true) => {
    if (canUseTransport(sessionRef.current, startedPlaybackSessionRef.current)) return false;
    startAttemptRef.current += 1;
    clearTimerRef(ctlTimerRef); clearTimerRef(bufferingTimer); bufferPausedRef.current = false; playerBufferingRef.current = false;
    setCountdown(null); setCurrent(null); currentRef.current = null; setLocalReady(false); setNeedsReady(false); readyByTapRef.current = false;
    pendingLoadRef.current = null; pendingQueueCtlRef.current = null; startSentRef.current = null; ctlRef.current = null; setCtl(null);
    needsRejoinRef.current = false; partnerNeedsRejoinRef.current = false;
    setAddOpen(false);
    if (publishHere && myId && listenChannel.current) {
      localPresenceRef.current = { userId: myId, state: 'here' };
      void listenChannel.current.track({ state: 'here' });
    }
    setIsPlaying(false); player.current?.pause(); playedItemRef.current = null;
    elapsedTrackRef.current = null; playedMsRef.current = 0; lastTickPositionRef.current = null; actuallyPlayingRef.current = false;
    return true;
  }, [myId]);
  useEffect(() => {
    const isReady = readyByTapRef.current || localReady || localPresenceRef.current?.state === 'ready';
    if (shouldExpireReadyForEmptyQueue(queue.length, canUseTransport(sessionRef.current, startedPlaybackSessionRef.current), isReady)) resetBeforeSharedStart();
  }, [localReady, queue.length, resetBeforeSharedStart]);
  const finishSession = useCallback((ended: ListenEnded) => {
    if (!belongsToSession(ended.session_id, sessionRef.current)) return;
    if (endedSessionRef.current === ended.session_id) return;
    endedSessionRef.current = ended.session_id;
    rejoinAttemptRef.current += 1; rejoinInFlightRef.current = false;
    clearTimerRef(ctlTimerRef); clearTimerRef(bufferingTimer); bufferPausedRef.current = false;
    pendingLoadRef.current = null; pendingQueueCtlRef.current = null; playedItemRef.current = null; startedPlaybackSessionRef.current = null; actuallyPlayingRef.current = false; lastTickPositionRef.current = null; setCountdown(null); setIsPlaying(false);
    setAddOpen(false);
    player.current?.pause();
    const room = listenChannel.current; listenChannel.current = null;
    if (room) void supabase.removeChannel(room);
    setSummary(ended);
  }, []);
  useEffect(() => { endTransitionRef.current = finishSession; }, [finishSession]);
  const loadPlayer = useCallback((videoId: string, positionMs: number, play: boolean) => {
    pendingLoadRef.current = { videoId, positionMs, play };
    if (!playerReadyRef.current) { setIsPlaying(false); return; }
    pendingLoadRef.current = null;
    player.current?.load(videoId, positionMs, play);
    setIsPlaying(play);
  }, []);
  const adoptSnapshot = useCallback((snapshot: RoomSnapshot) => {
    if (!belongsToSession(snapshot.sessionId, sessionRef.current) || sessionEnded()) return;
    const item = queueRef.current.find((row) => row.id === snapshot.queueId && row.video_id === snapshot.videoId);
    if (!item) { pendingSnapshotRef.current = snapshot; void queueQuery.refetch(); return; }
    pendingSnapshotRef.current = null;
    adoptedSnapshotRef.current = snapshot;
    currentRef.current = item; setCurrent(item);
    sharedPlaybackSessionRef.current = snapshot.sessionId;
    needsRejoinRef.current = true;
    setNeedsReady(!readyByTapRef.current);
    if (!readyByTapRef.current) setLocalReady(false);
    pendingLoadRef.current = { videoId: item.video_id, positionMs: Math.max(0, snapshot.positionMs), play: false };
    setIsPlaying(false);
    if (playerReadyRef.current) loadPlayer(item.video_id, Math.max(0, snapshot.positionMs), false);
    maybeStartRef.current();
  }, [loadPlayer, queueQuery.refetch]);
  useEffect(() => { adoptSnapshotRef.current = adoptSnapshot; }, [adoptSnapshot]);
  const sendCtl = useCallback(async (next: CtlDraft, waitForAck = false, startAttempt?: number, rejoinAttempt?: number): Promise<boolean> => {
    if (!listenChannel.current || sessionEnded()) {
      if (next.action === 'start') startSentRef.current = null;
      return false;
    }
    const channel = listenChannel.current;
    const control = stampCtl(next, serverNow());
    const startKey = `${sessionRef.current}:${control.queueId}`;
    const cancelUnconfirmedStart = () => {
      if (startAttempt === undefined || !shouldCancelUnconfirmedStart(control.action, isCurrentAttempt(startAttemptRef.current, startAttempt), activeStartAttemptRef.current === startAttempt, startSentRef.current === startKey)) return false;
      const pause = stampCtl({ ...control, action: 'pause', positionMs: playerPosRef.current, playing: false, at: serverNow(), reason: 'left' }, serverNow());
      startSentRef.current = null; activeStartAttemptRef.current = null;
      applyCtlRef.current(pause, true);
      void channel.send({ type: 'broadcast', event: 'ctl', payload: pause }).catch(() => {});
      return true;
    };
    if (applyControlBeforeSend(control.action, waitForAck) && control.reason !== 'buffering') applyCtlRef.current(control, true);
    try {
      const status = await channel.send({ type: 'broadcast', event: 'ctl', payload: control });
      if (control.action === 'start' && startAttempt !== undefined && !isCurrentAttempt(startAttemptRef.current, startAttempt)) {
        if (controlSendSucceeded(status) && activeStartAttemptRef.current === startAttempt) {
          const pause = stampCtl({ ...control, action: 'pause', positionMs: playerPosRef.current, playing: false, at: serverNow(), reason: 'left' }, serverNow());
          void channel.send({ type: 'broadcast', event: 'ctl', payload: pause });
          activeStartAttemptRef.current = null;
        }
        return false;
      }
      if (control.action === 'play' && waitForAck && rejoinAttempt !== undefined && !isCurrentAttempt(rejoinAttemptRef.current, rejoinAttempt)) return false;
      if (!controlSendSucceeded(status)) {
        if (cancelUnconfirmedStart()) {
          setError(t('listen.startSyncFailed'));
        } else setError(friendlyError(new Error('LISTEN_BROADCAST_FAILED')));
        return false;
      }
      // A start is gated on an acknowledged broadcast. Other controls apply locally without waiting.
      if (control.action === 'start' && activeStartAttemptRef.current === startAttempt) activeStartAttemptRef.current = null;
      if (control.action === 'start' || waitForAck) applyCtlRef.current(control, true);
      return true;
    } catch (reason) {
      if (control.action === 'start' && startAttempt !== undefined && !isCurrentAttempt(startAttemptRef.current, startAttempt)) {
        if (activeStartAttemptRef.current === startAttempt) {
          const pause = stampCtl({ ...control, action: 'pause', positionMs: playerPosRef.current, playing: false, at: serverNow(), reason: 'left' }, serverNow());
          void channel.send({ type: 'broadcast', event: 'ctl', payload: pause }).catch(() => {});
          activeStartAttemptRef.current = null;
        }
        return false;
      }
      if (cancelUnconfirmedStart()) {
        setError(t('listen.startSyncFailed'));
        return false;
      }
      if (control.action === 'play' && waitForAck && rejoinAttempt !== undefined && !isCurrentAttempt(rejoinAttemptRef.current, rejoinAttempt)) return false;
      if (control.action === 'start' && startSentRef.current === startKey) {
        startSentRef.current = null;
        setLocalReady(false); readyByTapRef.current = false; setNeedsReady(true);
        localPresenceRef.current = myId ? { userId: myId, state: 'here' } : null;
        void channel.track({ state: 'here' });
        setError(t('listen.startSyncFailed'));
      } else setError(friendlyError(reason));
      return false;
    }
  }, [myId, serverNow, t]);
  const runPlayback = useCallback((next: Ctl) => {
    if (sessionEnded() || !isLatestControl(ctlRef.current, next)) return;
    const wait = controlDelayMs(next.at, serverNow());
    if (wait > 20) {
      clearTimerRef(ctlTimerRef);
      ctlTimerRef.current = setTimeout(() => {
        ctlTimerRef.current = null;
        runPlaybackRef.current(next);
      }, wait);
      return;
    }
    if (next.action === 'start' && sessionRef.current) startedPlaybackSessionRef.current = sessionRef.current;
    if (next.action === 'start' && sessionRef.current) {
      sharedPlaybackSessionRef.current = sessionRef.current;
      needsRejoinRef.current = false; partnerNeedsRejoinRef.current = false;
      setNeedsReady(false); setToast(null);
    }
    if (!canPlayInRoom(focusedRef.current, appActiveRef.current)) return;
    const item = currentRef.current;
    if (!item || item.id !== next.queueId) return;
    if (next.action !== 'start' && !canUseTransport(sessionRef.current, startedPlaybackSessionRef.current)) return;
    const position = expectedPositionMs(next, serverNow());
    suppressStateUntilRef.current = Date.now() + 1200;
    if (!playerReadyRef.current) {
      loadPlayer(item.video_id, position, true);
      return;
    }
    if (next.action === 'start' || next.action === 'next' || next.action === 'skip') player.current?.load(item.video_id, position, true);
    else {
      if (next.action === 'seek' || shouldSeekForResume(playerPosRef.current, position)) player.current?.seekTo(position);
      player.current?.play();
    }
    setIsPlaying(true);
  }, [loadPlayer, serverNow]);
  useEffect(() => { runPlaybackRef.current = runPlayback; }, [runPlayback]);
  const applyCtl = useCallback((next: Ctl, local = false, replayPending = false) => {
    if (sessionEnded()) return;
    if (replayPending ? pendingQueueCtlRef.current !== next || ctlRef.current !== next : !newerCtl(ctlRef.current, next)) return;
    if (ctlTimerRef.current) clearTimeout(ctlTimerRef.current);
    if (!replayPending) {
      pendingQueueCtlRef.current = mergePendingQueueControl(pendingQueueCtlRef.current, next);
      // A newer control supersedes a snapshot that was waiting for its queue row.
      pendingSnapshotRef.current = null;
      ctlRef.current = next; setCtl(next);
    }
    // The control position is a target, not an observation from the player.
    if (next.action === 'start') setCountdown(3);
    if (shouldResetForPreStartPause(next.action, sessionRef.current, startedPlaybackSessionRef.current)) {
      resetBeforeSharedStart();
      return;
    }
    if (stopsRoom(next)) {
      clearTimerRef(bufferingTimer); bufferPausedRef.current = false; playerBufferingRef.current = false;
      setCountdown(null); pendingLoadRef.current = null; player.current?.pause(); setIsPlaying(false); setLocalReady(false); readyByTapRef.current = false;
      setCurrent(null); currentRef.current = null; playedItemRef.current = null; startedPlaybackSessionRef.current = null;
      sharedPlaybackSessionRef.current = null; needsRejoinRef.current = false; partnerNeedsRejoinRef.current = false; setNeedsReady(false);
      localPresenceRef.current = myId ? { userId: myId, state: 'here' } : null;
      void listenChannel.current?.track({ state: 'here' }).catch(() => {});
      elapsedTrackRef.current = null; playedMsRef.current = 0; lastTickPositionRef.current = null; actuallyPlayingRef.current = false;
      return;
    }
    const trackSelection = next.action === 'start' || next.action === 'next' || next.action === 'skip';
    if (replayPending || trackSelection || controlChangesTrack(currentRef.current?.id ?? null, next.queueId)) {
      const picked = queue.find((item) => item.id === next.queueId);
      if (!picked) {
        pendingQueueCtlRef.current = next;
        void queueQuery.refetch();
        return;
      }
      pendingQueueCtlRef.current = null;
      const changed = currentRef.current?.id !== picked.id;
      if (clearTimerOnTrackChange(bufferingTimer, currentRef.current?.id ?? null, picked.id)) { bufferPausedRef.current = false; playerBufferingRef.current = false; playedItemRef.current = null; }
      if (elapsedTrackRef.current !== picked.id) { elapsedTrackRef.current = picked.id; playedMsRef.current = 0; lastTickPositionRef.current = null; actuallyPlayingRef.current = false; }
      setCurrent(picked); currentRef.current = picked;
      if (changed && !trackSelection) {
        const position = next.playing ? expectedPositionMs(next, serverNow()) : next.positionMs;
        const readyToPlay = next.playing
          && controlDelayMs(next.at, serverNow()) <= 20
          && canUseTransport(sessionRef.current, startedPlaybackSessionRef.current)
          && canPlayInRoom(focusedRef.current, appActiveRef.current);
        loadPlayer(picked.video_id, position, readyToPlay);
        if (next.playing && !readyToPlay) runPlayback(next);
        return;
      }
      if (changed || trackSelection || replayPending) {
        const dueAndActive = next.playing
          && controlDelayMs(next.at, serverNow()) <= 20
          && canPlayInRoom(focusedRef.current, appActiveRef.current)
          && (next.action === 'start' || canUseTransport(sessionRef.current, startedPlaybackSessionRef.current));
        if (!dueAndActive) loadPlayer(picked.video_id, next.positionMs, false);
      }
    }
    if (!local && shouldIgnoreRemoteBufferPause(next.reason, bufferPausedRef.current || playerBufferingRef.current || bufferingTimer.current !== null)) {
      clearTimerRef(bufferingTimer);
      bufferPausedRef.current = true;
      setToast(partnerName ? t('listen.waitingVideo', { name: partnerName }) : t('listen.waitingVideoUnnamed'));
      return;
    }
    if (!local && next.reason === 'left') {
      partnerLeftRef.current = true;
      if (canUseTransport(sessionRef.current, startedPlaybackSessionRef.current)) partnerNeedsRejoinRef.current = true;
    }
    if (next.action === 'play') {
      clearTimerRef(bufferingTimer); bufferPausedRef.current = false; playerBufferingRef.current = false;
    }
    if (next.action === 'play' && sessionRef.current && sharedPlaybackSessionRef.current === sessionRef.current) {
      startedPlaybackSessionRef.current = sessionRef.current;
      needsRejoinRef.current = false; partnerNeedsRejoinRef.current = false;
      setNeedsReady(false);
    }
    if (next.action === 'seek' && !next.playing) {
      actuallyPlayingRef.current = false; lastTickPositionRef.current = null;
      suppressStateUntilRef.current = Date.now() + 1200;
      if (!playerReadyRef.current && currentRef.current) pendingLoadRef.current = { videoId: currentRef.current.video_id, positionMs: next.positionMs, play: false };
      else { player.current?.seekTo(next.positionMs); player.current?.pause(); }
      setIsPlaying(false);
      return;
    }
    if (next.action === 'pause' || !next.playing) {
      clearTimerRef(bufferingTimer); playerBufferingRef.current = false;
      actuallyPlayingRef.current = false; lastTickPositionRef.current = null;
      if (!playerReadyRef.current && currentRef.current) pendingLoadRef.current = updateDeferredLoadForControl(pendingLoadRef.current ?? { videoId: currentRef.current.video_id, positionMs: next.positionMs, play: false }, next);
      suppressStateUntilRef.current = Date.now() + 1200; player.current?.pause(); setIsPlaying(false);
      if (!local && next.reason === 'left') setToast(partnerName ? t('listen.pausedLeft', { name: partnerName }) : t('listen.pausedLeftUnnamed'));
      if (next.reason === 'buffering') setToast(partnerName ? t('listen.waitingVideo', { name: partnerName }) : t('listen.waitingVideoUnnamed'));
    } else {
      setToast(null);
      runPlayback(next);
    }
  }, [loadPlayer, myId, partnerName, queue, queueQuery.refetch, resetBeforeSharedStart, runPlayback, serverNow, t]);
  useEffect(() => { applyCtlRef.current = applyCtl; }, [applyCtl]);
  useEffect(() => { updateQueueRef.current = updateQueue; }, [updateQueue]);
  useEffect(() => {
    const pending = pendingQueueCtlRef.current;
    if (pending && queue.some((item) => item.id === pending.queueId)) applyCtlRef.current(pending, false, true);
    const snapshot = pendingSnapshotRef.current;
    if (snapshot && queue.some((item) => item.id === snapshot.queueId && item.video_id === snapshot.videoId)) adoptSnapshotRef.current(snapshot);
  }, [queue]);

  const maybeStart = useCallback(() => {
    const mine = localPresenceRef.current; const theirs = partnerPresenceRef.current; const song = currentRef.current; const sid = sessionRef.current;
    if (!song || !sid || !bothReady(mine, theirs) || !myId || !theirs?.userId || myId >= theirs.userId) return;
    if (shouldResumeAfterRejoin(sharedPlaybackSessionRef.current === sid, true, needsRejoinRef.current || partnerNeedsRejoinRef.current)) {
      if (rejoinInFlightRef.current) return;
      rejoinInFlightRef.current = true;
      const rejoinAttempt = ++rejoinAttemptRef.current;
      const latest = ctlRef.current;
      const adopted = adoptedSnapshotRef.current;
      const positionMs = latest?.queueId === song.id ? expectedPositionMs(latest, serverNow()) : adopted?.queueId === song.id ? adopted.positionMs : playerPosRef.current;
      void sendCtl({ action: 'play', queueId: song.id, videoId: song.video_id, positionMs, playing: true, at: serverNow(), by: myId }, true, undefined, rejoinAttempt).then((sent) => {
        if (!isCurrentAttempt(rejoinAttemptRef.current, rejoinAttempt)) return;
        rejoinInFlightRef.current = false;
        if (!sent) return;
        needsRejoinRef.current = false; partnerNeedsRejoinRef.current = false;
        setNeedsReady(false); setToast(null);
      });
      return;
    }
    const key = `${sid}:${song.id}`; if (startSentRef.current === key) return;
    startSentRef.current = key;
    const attempt = ++startAttemptRef.current;
    activeStartAttemptRef.current = attempt;
    void sendCtl({ action: 'start', queueId: song.id, videoId: song.video_id, positionMs: 0, playing: true, at: serverNow() + COUNTDOWN_MS, by: myId }, false, attempt);
  }, [myId, sendCtl, serverNow]);
  useEffect(() => { maybeStartRef.current = maybeStart; }, [maybeStart]);

  useEffect(() => {
    if (!coupleId || !myId || startedRef.current === coupleId) return;
    startedRef.current = coupleId;
    let alive = true;
    let room: any = null;
    const failInit = (reason: unknown) => {
      if (!alive || (room && listenChannel.current && listenChannel.current !== room)) return;
      startedRef.current = null; setInitFailed(true); setError(friendlyError(reason));
      setChannelConnected(false);
      if (room) { if (listenChannel.current === room) listenChannel.current = null; void supabase.removeChannel(room); room = null; }
      coupleOff.current?.(); coupleOff.current = null;
    };
    void (async () => {
      try {
        setInitFailed(false); setChannelConnected(false);
        const started = await startListen(true);
        if (!alive) return;
        if (sessionRef.current !== started.session_id) {
          rejoinAttemptRef.current += 1; rejoinInFlightRef.current = false; startAttemptRef.current += 1; activeStartAttemptRef.current = null; lastSnapshotKeyRef.current = null; pendingSnapshotRef.current = null; adoptedSnapshotRef.current = null;
          startedPlaybackSessionRef.current = null; playedItemRef.current = null;
          sharedPlaybackSessionRef.current = null; needsRejoinRef.current = false; partnerNeedsRejoinRef.current = false;
          elapsedTrackRef.current = null; playedMsRef.current = 0; lastTickPositionRef.current = null; actuallyPlayingRef.current = false;
          setCurrent(null); currentRef.current = null; setLocalReady(false); setNeedsReady(false); readyByTapRef.current = false;
          setAddOpen(false);
          pendingLoadRef.current = null; pendingQueueCtlRef.current = null; startSentRef.current = null;
        }
        endedSessionRef.current = null;
        setSessionId(started.session_id); sessionRef.current = started.session_id;
        coupleOff.current = onCoupleEvent((ev, payload) => {
          if (ev === 'listen_queue') updateQueueRef.current();
          if (ev === 'listen_ended') { const event = payload as ListenEnded | null; if (event?.session_id === sessionRef.current) endTransitionRef.current(event); }
        });
        const samples: ClockSample[] = [];
        for (let i = 0; i < 3; i++) {
          const t0 = Date.now(); const serverMs = await listenClock(); const t1 = Date.now(); samples.push({ t0, serverMs, t1 });
          if (!alive || !belongsToSession(started.session_id, sessionRef.current) || endedSessionRef.current === started.session_id) return;
        }
        if (!alive || !belongsToSession(started.session_id, sessionRef.current) || endedSessionRef.current === started.session_id) return;
        offsetRef.current = clockOffset(samples);
        room = supabase.channel(`listen:${coupleId}`, { config: { private: true, broadcast: { ack: true }, presence: { key: myId } } });
        room.on('broadcast', { event: 'ctl' }, (message: { payload: unknown }) => applyCtlRef.current(message.payload as Ctl));
        room.on('broadcast', { event: 'heart' }, (message: { payload: unknown }) => {
          const payload = message.payload as { by?: string; videoId?: string; positionMs?: number };
          if (!controlMatchesCurrentTrack(payload.videoId, currentRef.current?.video_id ?? null)) return;
          const id = Date.now() + Math.random(); setHearts((old) => [...old.slice(-7), { id, by: payload.by ?? '' }]);
          setTimeout(() => setHearts((old) => old.filter((heart) => heart.id !== id)), 2600);
        });
        room.on('broadcast', { event: 'room_snapshot' }, (message: { payload: unknown }) => {
          const snapshot = message.payload as Partial<RoomSnapshot> | null;
          if (!snapshot || typeof snapshot.sessionId !== 'string' || typeof snapshot.queueId !== 'string' || typeof snapshot.videoId !== 'string' || typeof snapshot.positionMs !== 'number') return;
          adoptSnapshotRef.current(snapshot as RoomSnapshot);
        });
        room.on('presence', { event: 'sync' }, () => {
          const state = room.presenceState() as Record<string, { state?: Presence['state'] }[]>;
          const latestPartnerId = partnerIdRef.current;
          const otherEntry = latestPartnerId ? [latestPartnerId, state[latestPartnerId]] as const : Object.entries(state).find(([key]) => key !== myId);
          const other = otherEntry?.[1]?.at(-1);
          const presence = other ? { userId: otherEntry?.[0] ?? '', state: other.state ?? 'here' } as Presence : null;
          const sharedStartExists = canUseTransport(sessionRef.current, startedPlaybackSessionRef.current);
          if (!presence || presence.state === 'away') {
            partnerNeedsRejoinRef.current = true;
            lastSnapshotKeyRef.current = null;
            if (shouldCancelStartForAway(ctlRef.current, sharedStartExists, serverNow())) resetBeforeSharedStart();
          }
          if (presence && (presence.state === 'here' || presence.state === 'ready')) {
            if (partnerLeftRef.current) setToast(null);
            partnerLeftRef.current = false;
            const sid = sessionRef.current; const item = currentRef.current; const active = ctlRef.current;
            if (sid && item && canUseTransport(sid, startedPlaybackSessionRef.current) && sharedPlaybackSessionRef.current === sid && active?.queueId === item.id) {
              const key = `${sid}:${presence.userId}:${active.sentAt}`;
              if (lastSnapshotKeyRef.current !== key) {
                lastSnapshotKeyRef.current = key;
                const positionMs = active.playing ? expectedPositionMs(active, serverNow()) : playerPosRef.current;
                void room.send({ type: 'broadcast', event: 'room_snapshot', payload: { sessionId: sid, queueId: item.id, videoId: item.video_id, positionMs } });
              }
            }
          }
          partnerPresenceRef.current = presence; setPartnerPresence(presence); maybeStartRef.current();
        });
        listenChannel.current = room;
        room.subscribe(async (status: string) => {
          if (status === 'SUBSCRIBED') {
            let presenceAttempt = 0;
            try {
              presenceAttempt = ++presenceAttemptRef.current;
              const initialState = initialPresenceState(focusedRef.current, appActiveRef.current);
              const tracked = await room.track({ state: initialState });
              if (tracked !== 'ok') throw new Error('LISTEN_PRESENCE_TRACK_FAILED');
              if (!alive || listenChannel.current !== room || !isCurrentAttempt(presenceAttemptRef.current, presenceAttempt)) return;
              const currentPresence = initialPresenceState(focusedRef.current, appActiveRef.current);
              if (currentPresence !== initialState) {
                const refreshed = await room.track({ state: currentPresence });
                if (refreshed !== 'ok') throw new Error('LISTEN_PRESENCE_TRACK_FAILED');
              }
              if (!alive || listenChannel.current !== room || !isCurrentAttempt(presenceAttemptRef.current, presenceAttempt)) return;
              localPresenceRef.current = { userId: myId, state: currentPresence };
              setChannelConnected(true);
            }
            catch (reason) {
              if (!alive || listenChannel.current !== room || !isCurrentAttempt(presenceAttemptRef.current, presenceAttempt)) return;
              failInit(reason);
            }
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') failInit(new Error(status));
        });
        // Queue and end events come over the app's shared couple channel; opening couple:{id} here
        // would hand back that same channel, and removing it on leave would cut all realtime.
      } catch (reason) { failInit(reason); }
    })();
    return () => { alive = false; readyAttemptRef.current += 1; if (startedRef.current === coupleId) startedRef.current = null; if (room) { if (listenChannel.current === room) listenChannel.current = null; void supabase.removeChannel(room); } coupleOff.current?.(); coupleOff.current = null; };
  }, [coupleId, myId, initAttempt]);

  useEffect(() => {
    if (countdown == null || !ctl) return;
    const tick = () => { const left = Math.max(0, Math.ceil((ctl.at - serverNow()) / 1000)); setCountdown(left || null); };
    tick(); const timer = setInterval(tick, 100); return () => clearInterval(timer);
  }, [countdown != null, ctl, serverNow]);

  const leaveRoom = useCallback(() => {
    const song = currentRef.current; const old = ctlRef.current;
    const hadSharedStart = canUseTransport(sessionRef.current, startedPlaybackSessionRef.current);
    awayRef.current = true;
    presenceAttemptRef.current += 1; startAttemptRef.current += 1; rejoinAttemptRef.current += 1; rejoinInFlightRef.current = false;
    readyAttemptRef.current += 1;
    setChannelConnected(false);
    needsRejoinRef.current = hadSharedStart;
    setNeedsReady(hadSharedStart);
    clearTimerRef(ctlTimerRef);
    clearTimerRef(bufferingTimer); bufferPausedRef.current = false; playerBufferingRef.current = false;
    setCountdown(null); pendingLoadRef.current = null; setLocalReady(false); readyByTapRef.current = false;
    actuallyPlayingRef.current = false; lastTickPositionRef.current = null;
    localPresenceRef.current = myId ? { userId: myId, state: 'away' } : null;
    if (myId && listenChannel.current) void listenChannel.current.track({ state: 'away' });
    if (song && old && localPresenceRef.current?.state === 'away') {
      player.current?.pause(); setIsPlaying(false);
      sendCtl({ action: 'pause', queueId: song.id, videoId: song.video_id, positionMs: playerPosRef.current, playing: false, at: serverNow(), by: myId, reason: 'left' });
    } else if (song) { player.current?.pause(); setIsPlaying(false); }
    if (!hadSharedStart) resetBeforeSharedStart(false);
  }, [myId, resetBeforeSharedStart, sendCtl, serverNow]);
  useEffect(() => { leaveRef.current = leaveRoom; }, [leaveRoom]);
  const returnToRoom = useCallback(() => {
    if (!awayRef.current) return;
    awayRef.current = false;
    const presenceAttempt = ++presenceAttemptRef.current;
    const sid = sessionRef.current;
    const wasStarted = !!sid && (sharedPlaybackSessionRef.current === sid || startedPlaybackSessionRef.current === sid);
    needsRejoinRef.current = wasStarted;
    setNeedsReady(wasStarted); setLocalReady(false); readyByTapRef.current = false;
    localPresenceRef.current = null;
    const channel = listenChannel.current;
    if (channel) void channel.track({ state: 'here' }).then((status: string) => {
      if (status !== 'ok') throw new Error('LISTEN_PRESENCE_TRACK_FAILED');
      if (!isCurrentAttempt(presenceAttemptRef.current, presenceAttempt) || listenChannel.current !== channel || !focusedRef.current || !appActiveRef.current) return;
      localPresenceRef.current = myId ? { userId: myId, state: 'here' } : null;
      setChannelConnected(true);
    }).catch((reason: unknown) => {
      if (!isCurrentAttempt(presenceAttemptRef.current, presenceAttempt) || listenChannel.current !== channel) return;
      setChannelConnected(false); setError(friendlyError(reason));
    });
    const song = currentRef.current;
    if (song) {
      const latest = ctlRef.current;
      const positionMs = latest?.queueId === song.id ? expectedPositionMs(latest, serverNow()) : playerPosRef.current;
      playerReadyRef.current = false;
      pendingLoadRef.current = { videoId: song.video_id, positionMs, play: false };
      player.current?.reload();
    }
  }, [myId, serverNow]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      appActiveRef.current = state === 'active';
      setAppActive(appActiveRef.current);
      if (!appActiveRef.current) leaveRef.current();
      else if (focusedRef.current) returnToRoom();
    });
    return () => sub.remove();
  }, [returnToRoom]);
  useFocusEffect(useCallback(() => {
    focusedRef.current = true;
    setRoomFocused(true);
    if (localPresenceRef.current?.state === 'away' && !awayRef.current) awayRef.current = true;
    returnToRoom();
    return () => { focusedRef.current = false; setRoomFocused(false); leaveRef.current(); };
  }, [returnToRoom]));

  const controls = useMemo(() => {
    const control = (action: 'play' | 'pause' | 'seek' | 'skip', pos = playerPosRef.current, reason?: Ctl['reason']) => {
      const item = currentRef.current; if (!item) return false;
      if (action === 'play' && !canMirrorPlayerPlay(sessionRef.current, startedPlaybackSessionRef.current, needsRejoinRef.current, partnerNeedsRejoinRef.current, focusedRef.current, appActiveRef.current)) return false;
      const next: CtlDraft = { action, queueId: item.id, videoId: item.video_id, positionMs: Math.max(0, pos), playing: action === 'play' || (action === 'seek' && !!ctlRef.current?.playing), at: serverNow(), by: myId, ...(reason ? { reason } : {}) };
      sendCtl(next);
      return true;
    };
    return control;
  }, [myId, sendCtl, serverNow]);

  const ready = async () => {
    const song = currentRef.current ?? queue[0]; const channel = listenChannel.current; if (!song || !channel || !channelConnected) return;
    const attempt = ++readyAttemptRef.current;
    presenceAttemptRef.current += 1; rejoinAttemptRef.current += 1; rejoinInFlightRef.current = false;
    if (elapsedTrackRef.current !== song.id) { elapsedTrackRef.current = song.id; playedMsRef.current = 0; lastTickPositionRef.current = null; actuallyPlayingRef.current = false; }
    const readyPosition = currentRef.current?.id === song.id ? playerPosRef.current : 0;
    setError(null); setCurrent(song); currentRef.current = song; readyByTapRef.current = true; setLocalReady(true);
    loadPlayer(song.video_id, readyPosition, false);
    try {
      const status = await channel.track({ state: 'ready' });
      if (status !== 'ok') throw new Error('LISTEN_PRESENCE_TRACK_FAILED');
      if (!isCurrentAttempt(readyAttemptRef.current, attempt) || listenChannel.current !== channel) return;
      localPresenceRef.current = { userId: myId, state: 'ready' };
      const sid = sessionRef.current;
      if (sid && sharedPlaybackSessionRef.current === sid) startedPlaybackSessionRef.current = sid;
      const waitingForSharedResume = !!sid && sharedPlaybackSessionRef.current === sid && (needsRejoinRef.current || partnerNeedsRejoinRef.current);
      setNeedsReady(waitingForSharedResume);
      if (partnerLeftRef.current) { partnerLeftRef.current = false; setToast(null); }
      maybeStartRef.current();
    } catch (reason) {
      if (!isCurrentAttempt(readyAttemptRef.current, attempt) || listenChannel.current !== channel) return;
      setLocalReady(false); readyByTapRef.current = false; localPresenceRef.current = { userId: myId, state: 'here' };
      setCurrent(null); currentRef.current = null; pendingLoadRef.current = null; player.current?.pause(); setIsPlaying(false);
      setError(friendlyError(reason));
    }
  };

  const onPlayerEvent = async (event: PlayerEvent) => {
    if (sessionEnded()) return;
    if ((event.type === 'state' || event.type === 'tick') && !playerEventMatchesTrack(event.videoId, currentRef.current?.video_id ?? null)) return;
    if (event.type === 'loadFailed') {
      setPlayerLoadFailed(true); playerReadyRef.current = false;
      setIsPlaying(false);
      actuallyPlayingRef.current = false; lastTickPositionRef.current = null;
      const song = currentRef.current; const latest = ctlRef.current;
      if (song) pendingLoadRef.current = { videoId: song.video_id, positionMs: latest?.playing ? expectedPositionMs(latest, serverNow()) : playerPosRef.current, play: !!latest?.playing && canUseTransport(sessionRef.current, startedPlaybackSessionRef.current) };
      return;
    }
    if (event.type === 'ready') {
      playerReadyRef.current = true;
      actuallyPlayingRef.current = false; lastTickPositionRef.current = null;
      setPlayerLoadFailed(false);
      const pending = pendingLoadRef.current; pendingLoadRef.current = null;
      const latest = ctlRef.current;
      if (pending) {
        const currentItem = currentRef.current;
        const latestApplies = !!latest?.playing && latest.queueId === currentItem?.id;
        const canResume = pending.play && latestApplies && (latest?.action === 'start' || canUseTransport(sessionRef.current, startedPlaybackSessionRef.current));
        const due = !!latest && controlDelayMs(latest.at, serverNow()) <= 20;
        const playNow = canResume && due && canPlayInRoom(focusedRef.current, appActiveRef.current);
        if (playNow && latest?.action === 'start' && sessionRef.current) {
          startedPlaybackSessionRef.current = sessionRef.current;
          sharedPlaybackSessionRef.current = sessionRef.current;
        }
        const position = canResume && latest ? expectedPositionMs(latest, serverNow()) : pending.positionMs;
        loadPlayer(pending.videoId, position, playNow);
        if (canResume && !due && latest) runPlaybackRef.current(latest);
      }
      else if (currentRef.current) {
        const canResume = !!latest?.playing && latest.queueId === currentRef.current.id
          && (latest.action === 'start' || canUseTransport(sessionRef.current, startedPlaybackSessionRef.current));
        const due = !!latest && controlDelayMs(latest.at, serverNow()) <= 20;
        const play = canResume && due && canPlayInRoom(focusedRef.current, appActiveRef.current);
        const position = latest ? expectedPositionMs(latest, serverNow()) : playerPosRef.current;
        loadPlayer(currentRef.current.video_id, position, play);
        if (canResume && !due && latest) runPlaybackRef.current(latest);
      }
      return;
    }
    if (event.type === 'tick') {
      const trackId = currentRef.current?.id ?? null;
      if (trackId && elapsedTrackRef.current === trackId && actuallyPlayingRef.current && lastTickPositionRef.current !== null) {
        playedMsRef.current = accumulatePlayTime(playedMsRef.current, event.positionMs - lastTickPositionRef.current, true);
      }
      lastTickPositionRef.current = actuallyPlayingRef.current ? event.positionMs : null;
      setPlayerPos(event.positionMs); playerPosRef.current = event.positionMs;
      const currentCtl = ctlRef.current;
      if (currentCtl && canCorrectDrift(currentCtl, currentRef.current?.id ?? null, serverNow()) && Date.now() - lastDriftRef.current >= 2000) {
        lastDriftRef.current = Date.now(); const seek = driftAction(event.positionMs, expectedPositionMs(currentCtl, serverNow()));
        if (seek) { player.current?.seekTo(seek.seekTo); controls('seek', seek.seekTo); }
      }
      return;
    }
    if (event.type === 'error') {
      const song = currentRef.current; const sid = sessionRef.current;
      const errorVideoId = (event as typeof event & { videoId?: string }).videoId;
      if (song && sid && (event.code === 101 || event.code === 150) && playerErrorMatchesTrack(errorVideoId, song.video_id)) {
        void listenMark(sid, song.id, 'blocked').catch((reason) => setError(friendlyError(reason)));
        setToast(t('listen.blocked'));
        const next = queue.find((item) => item.id !== song.id);
        if (next) { const nextCtl: CtlDraft = { action: 'next', queueId: next.id, videoId: next.video_id, positionMs: 0, playing: true, at: serverNow(), by: myId, reason: 'blocked' }; sendCtl(nextCtl); }
        else { sendCtl({ action: 'skip', queueId: song.id, videoId: song.video_id, positionMs: playerPosRef.current, playing: false, at: serverNow(), by: myId, reason: 'blocked' }); updateQueueRef.current(); }
      } else setToast(t('listen.playerError'));
      return;
    }
    if (event.type !== 'state') return;
    setPlayerPos(event.positionMs); playerPosRef.current = event.positionMs;
    if (event.state === 'playing') {
      playerBufferingRef.current = false;
      playedItemRef.current = currentRef.current?.id ?? null; actuallyPlayingRef.current = true; lastTickPositionRef.current = event.positionMs;
    } else if (event.state === 'paused' || event.state === 'buffering' || event.state === 'ended') {
      playerBufferingRef.current = event.state === 'buffering';
      actuallyPlayingRef.current = false; lastTickPositionRef.current = null;
    }
    if (event.state === 'buffering') {
      clearTimerRef(bufferingTimer);
      // Start-up buffering is normal; only a stall after this song has played pauses the partner.
      const bufferingSongId = currentRef.current?.id ?? null;
      if (!bufferingSongId || playedItemRef.current !== bufferingSongId) return;
      bufferingTimer.current = setTimeout(() => {
        bufferingTimer.current = null;
        if (currentRef.current?.id !== bufferingSongId) return;
        bufferPausedRef.current = true; controls('pause', event.positionMs, 'buffering');
      }, 700);
      return;
    }
    clearTimerRef(bufferingTimer);
    if (event.state === 'ended') {
      const song = currentRef.current; const sid = sessionRef.current;
      if (!song || !sid) return;
      void listenMark(sid, song.id, 'played').catch((reason) => setError(friendlyError(reason)));
      const next = queue.find((item) => item.id !== song.id);
      if (next) { const who = next.added_by === myId ? t('listen.yourPick') : partnerName ?? t('games.partnerTheyCap'); const version = setToast(t('listen.upNext', { title: next.title, who })); toastTimerRef.current = setTimeout(() => { if (toastAttemptRef.current === version) setToast(null); }, 3000); const nextCtl: CtlDraft = { action: 'next', queueId: next.id, videoId: next.video_id, positionMs: 0, playing: true, at: serverNow() + 3000, by: myId }; sendCtl(nextCtl); updateQueueRef.current(); }
      else { sendCtl({ action: 'skip', queueId: song.id, videoId: song.video_id, positionMs: event.positionMs, playing: false, at: serverNow(), by: myId, reason: 'ended' }); setToast(t('listen.queueEmpty')); updateQueueRef.current(); }
      return;
    }
    if (event.state === 'playing' && bufferPausedRef.current) { bufferPausedRef.current = false; controls('play', event.positionMs); return; }
    const latestControl = ctlRef.current;
    if (shouldMirrorPlayerState(event.state, readyByTapRef.current, controlMatchesCurrentTrack(latestControl?.queueId, currentRef.current?.id ?? null), !!latestControl?.playing, suppressStateUntilRef.current, Date.now())) {
      const action = nativeStateAction(event.state); if (!action) return; setIsPlaying(event.state === 'playing');
      const accepted = controls(action, event.positionMs);
      if (action === 'play' && !accepted) {
        suppressStateUntilRef.current = Date.now() + 1200;
        player.current?.pause(); setIsPlaying(false);
      }
    }
  };

  const skip = async () => {
    const song = currentRef.current; const sid = sessionRef.current; if (!song || !sid) return;
    if (!canUseTransport(sid, startedPlaybackSessionRef.current)) return;
    setError(null);
    try {
      await listenMark(sid, song.id, 'skipped');
      if (!coupleId) throw new Error('LISTEN_QUEUE_REFRESH_FAILED');
      const queueKey = listenQk.queueFor(coupleId);
      await qc.refetchQueries({ queryKey: queueKey, exact: true, type: 'active' }, { throwOnError: true });
      const queueState = qc.getQueryState<ListenRoomData>(queueKey);
      const refreshed = qc.getQueryData<ListenRoomData>(queueKey);
      if (!refreshed || !canAdvanceAfterQueueRefresh(queueState?.status, !!refreshed.items)) throw new Error('LISTEN_QUEUE_REFRESH_FAILED');
      const freshQueue = refreshed.items;
      const unchanged = sessionRef.current === sid && currentRef.current?.id === song.id && ctlRef.current?.queueId === song.id && !sessionEnded();
      if (unchanged) {
        const next = freshQueue.find((item) => item.id !== song.id);
        if (next) { const nextCtl: CtlDraft = { action: 'next', queueId: next.id, videoId: next.video_id, positionMs: 0, playing: true, at: serverNow(), by: myId }; sendCtl(nextCtl); }
        else sendCtl({ action: 'skip', queueId: song.id, videoId: song.video_id, positionMs: playerPosRef.current, playing: false, at: serverNow(), by: myId });
      }
    }
    catch (reason) { setError(friendlyError(reason)); }
    finally { updateQueue(); }
  };
  const endSession = async () => {
    const sid = sessionRef.current; if (!sid) return;
    setError(null);
    try {
      const song = currentRef.current;
      if (song && shouldMarkCurrentPlayed(song.id, elapsedTrackRef.current, playedMsRef.current)) {
        try { await listenMark(sid, song.id, 'played'); } catch { /* Ending the session still takes priority. */ }
      }
      const result = await endListen(sid);
      if (belongsToSession(sid, sessionRef.current) && belongsToSession(result.session_id, sid)) finishSession(result);
    }
    catch (reason) { setError(friendlyError(reason)); }
  };
  const heart = async () => {
    if (!gate.check('listen_hearts')) return;
    const song = currentRef.current; const sid = sessionRef.current; if (!song || !sid) return;
    const positionMs = playerPosRef.current;
    try {
      await listenHeart(sid, song.video_id, positionMs);
      if (sessionRef.current !== sid || currentRef.current?.id !== song.id || sessionEnded()) return;
      const payload = { videoId: song.video_id, positionMs, by: myId };
      void listenChannel.current?.send({ type: 'broadcast', event: 'heart', payload });
      const id = Date.now() + Math.random();
      setHearts((old) => [...old.slice(-7), { id, by: myId }]);
      setTimeout(() => setHearts((old) => old.filter((item) => item.id !== id)), 2600);
    }
    catch (reason) { if (!gate.handleError(reason)) setError(friendlyError(reason)); }
  };
  const openJam = () => { setError(null); setJamOpen(true); };
  const retryPlayer = () => { setPlayerLoadFailed(false); player.current?.reload(); };
  const retryInit = () => {
    const hadSharedStart = canUseTransport(sessionRef.current, startedPlaybackSessionRef.current);
    resetBeforeSharedStart(false);
    setError(null); setInitFailed(false); setAddOpen(false); setChannelConnected(false); startedRef.current = null; readyAttemptRef.current += 1; presenceAttemptRef.current += 1; startAttemptRef.current += 1; rejoinAttemptRef.current += 1; rejoinInFlightRef.current = false;
    if (listenChannel.current) { void supabase.removeChannel(listenChannel.current); listenChannel.current = null; }
    coupleOff.current?.(); coupleOff.current = null;
    localPresenceRef.current = null; partnerPresenceRef.current = null; setPartnerPresence(null); if (!hadSharedStart) startSentRef.current = null;
    setInitAttempt((attempt) => attempt + 1);
  };

  const currentWord = current ? (current.added_by === myId ? t('listen.yourPick') : partnerName ? t('listen.partnerPick', { name: partnerName }) : t('listen.partnerPickUnnamed')) : null;
  const playerView = current ? <View style={{ width: playerWidth, height: playerHeight, minWidth: 200, minHeight: 200, alignSelf: 'center', overflow: 'hidden', borderRadius: radii.md }}><YouTubeRoomPlayer ref={player} width={playerWidth} onEvent={(event: PlayerEvent) => void onPlayerEvent(event)} /></View> : null;
  const presenceText = partnerPresence?.state === 'ready' ? t('listen.readyPresence', { name: partnerName ?? t('games.partnerTheyCap') }) : partnerPresence?.state === 'playing' ? t('listen.playingPresence', { name: partnerName ?? t('games.partnerTheyCap') }) : partnerPresence?.state === 'away' ? t('listen.awayPresence', { name: partnerName ?? t('games.partnerTheyCap') }) : partnerPresence ? t('listen.here', { name: partnerName ?? t('games.partnerTheyCap') }) : t(partnerName ? 'listen.waitingReady' : 'listen.waitingReadyUnnamed', partnerName ? { name: partnerName } : undefined);
  const dateLine = dateQuery.data?.active ? t('listen.dateNext', { date: new Date(dateQuery.data.next_at).toLocaleString() }) : t('listen.setDate');

  if (summary) return <Screen wide={isWide}><BackRow /><SessionEnded summary={summary} onBack={() => router.replace('/(tabs)/together' as never)} /></Screen>;

  const songControls = current && !needsReady ? <View style={{ gap: spacing.sm }}>
    <H1>{t('listen.nowPlaying')}</H1><Body>{currentWord}</Body>
    <Text style={{ color: c.text, fontFamily: fonts.bold, fontSize: 20 }}>{current.title}</Text>
    {current.note ? <Body muted>{t('listen.noteQuote', { note: current.note })}</Body> : null}
    <Body muted>{presenceText}</Body>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
      <Button title={isPlaying ? t('listen.pause') : t('listen.play')} variant="ghost" disabled={!isPlaying && (!canUseTransport(sessionId, startedPlaybackSessionRef.current) || needsRejoinRef.current || partnerNeedsRejoinRef.current)} onPress={() => controls(isPlaying ? 'pause' : 'play')} />
      <Button title={t('listen.skip')} variant="ghost" disabled={!canUseTransport(sessionId, startedPlaybackSessionRef.current) || needsRejoinRef.current || partnerNeedsRejoinRef.current} onPress={() => void skip()} />
      <Button title={t('listen.heart')} variant="ghost" onPress={() => void heart()} />
      <Button title={t('listen.endSession')} variant="ghost" onPress={() => void endSession()} />
    </View>
  </View> : current || queue.length ? <View style={{ gap: spacing.sm }}><Body muted>{presenceText}</Body><Button title={localReady ? t('listen.waitingReady', { name: partnerName ?? t('games.partnerThey') }) : t('listen.ready')} disabled={!channelConnected} onPress={() => void ready()} /></View> : <View style={{ gap: spacing.md }}>
    <H1>{t('listen.title')}</H1><Body muted>{t('listen.startHint')}</Body><Button title={t('listen.addSong')} onPress={() => setAddOpen(true)} />
  </View>;
  const addSongPanel = addOpen ? <AddSongPanel onClose={() => setAddOpen(false)} onAdded={() => { setAddOpen(false); updateQueueRef.current(); }} /> : null;
  const rightContent = <View style={{ gap: spacing.md, padding: spacing.md, paddingBottom: spacing.xl }}>
    {addOpen ? addSongPanel : <>
      {songControls}
      {queue.length ? <RoomQueue queue={queue.filter((item) => item.id !== current?.id)} nextPick={nextPick} myId={myId} partnerName={partnerName} onChanged={updateQueue} onError={setError} /> : null}
      {current || queue.length ? <Button title={t('listen.addSong')} variant="ghost" onPress={() => setAddOpen(true)} /> : null}
    </>}
    {playerLoadFailed ? <View style={{ gap: spacing.xs }}><Body muted>{t('listen.playerLoadFailed')}</Body><Button title={t('listen.retryPlayer')} variant="ghost" onPress={retryPlayer} /></View> : null}
    {error ? <Text accessibilityRole="alert" style={{ color: c.warning }}>{error}</Text> : null}
    {initFailed ? <Button title={t('games.tryAgain')} variant="ghost" onPress={retryInit} /> : null}
    <View style={{ gap: spacing.xs }}>
      <PressableScale accessibilityRole="button" accessibilityLabel={t('listen.jamTitle')} onPress={openJam} style={{ minHeight: 74 }}><Card quiet style={{ marginBottom: 0 }}><Text style={{ color: c.text, fontFamily: fonts.bold, fontSize: 16 }}>{t('listen.jamTitle')}</Text><Body muted>{t('listen.jamSubtitle')}</Body></Card></PressableScale>
      <Button title={dateLine} variant="ghost" onPress={() => router.push('/listen/date' as never)} />
    </View>
  </View>;
  const right = <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'} contentContainerStyle={{ flexGrow: 1 }}>{rightContent}</ScrollView>;
  const playerStatus = <View style={{ alignItems: 'center', gap: spacing.xs }}>
    {current ? <Text style={{ color: c.textMuted, fontFamily: fonts.medium, textAlign: 'center' }}>{currentWord}</Text> : null}
    {countdown != null ? <Text accessibilityLiveRegion="polite" style={{ color: c.link, fontFamily: fonts.number, fontSize: 32, textAlign: 'center' }}>{t('listen.countdown', { count: countdown })}</Text> : null}
    {toast ? <Body muted>{toast}</Body> : null}
    {hearts.length ? <View accessibilityLabel={t('listen.heartsStrip')} style={{ flexDirection: 'row', gap: spacing.xs }}><Text style={{ color: c.link }}>{'\u2665\uFE0E'} {hearts.length}</Text></View> : null}
  </View>;
  const left = <View style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-start', gap: spacing.md, padding: spacing.md }}>
    {playerView}{playerStatus}
  </View>;
  const body = isWide && current ? <View style={{ flex: 1, flexDirection: 'row' }}><View style={{ flex: 1 }}>{left}</View><View style={{ width: spacing.lg }} /><View style={{ flex: 1 }}>{right}</View></View>
    : isWide ? <View style={{ flex: 1, alignItems: 'center' }}><ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'} contentContainerStyle={{ flexGrow: 1, width: '100%', maxWidth: 640, alignSelf: 'center' }}>{rightContent}</ScrollView></View>
    : fold.tabletop && current ? <View style={{ flex: 1 }}><View style={{ height: '48%', alignItems: 'center', justifyContent: 'center' }}>{playerView}{playerStatus}</View><View style={{ flex: 1 }}>{right}</View></View>
    : current ? <View style={{ flex: 1 }}><View style={{ alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.md }}>{playerView}{playerStatus}</View><ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'} contentContainerStyle={{ gap: spacing.md, paddingBottom: spacing.xl }}>{rightContent}</ScrollView></View>
    : <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'} contentContainerStyle={{ gap: spacing.md, paddingBottom: spacing.xl }}>{rightContent}</ScrollView>;

  return <Screen wide={isWide}><BackRow />{roomFocused && appActive ? <ListenKeepAwake /> : null}{body}
    <JamSheet visible={jamOpen} partnerName={partnerName} onClose={() => setJamOpen(false)} />
    {gate.sheet}
  </Screen>;
}
