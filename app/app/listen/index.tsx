import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoid } from '../../src/components/KeyboardAvoid';
import { AppState, Platform, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { Check, Clock3, Headphones, Heart, History, Moon, Pause, Phone, Play, SkipForward } from 'lucide-react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useFocusEffect, useRouter } from 'expo-router';
import { useKeepAwake } from 'expo-keep-awake';
import NetInfo from '@react-native-community/netinfo';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { RoomQueue } from '../../src/components/listen/RoomQueue';
import { SessionEnded } from '../../src/components/listen/SessionEnded';
import { JamSheet } from '../../src/components/listen/JamSheet';
import { AddSongPanel, type AddFooterState } from '../../src/components/listen/AddSongPanel';
import { YouTubeRoomPlayer, type PlayerEvent, type YouTubeRoomPlayerHandle } from '../../src/components/listen/YouTubeRoomPlayer';
import { Button, Card, H1, PressableScale, Screen, Body } from '../../src/ui';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii, spacing } from '../../src/theme/tokens';
import { useT } from '../../src/i18n';
import { useAuth, useMyCouple } from '../../src/lib/AppProvider';
import { useListenDate, useListenQueue, listenQk } from '../../src/lib/listenHooks';
import { acquireListenChannel, endListen, releaseListenChannel, listenBegan, listenClock, listenHeart, listenMark, removeListenChannel, startListen } from '../../src/lib/listenApi';
import { friendlyError } from '../../src/lib/errors';
import type { ListenEnded, ListenQueueItem, ListenRoomData } from '../../src/lib/listen';
import { useFold } from '../../src/lib/useFold';
import { supabase } from '../../src/lib/supabase';
import { onCoupleEvent } from '../../src/sync/realtime';
import { accumulatePlayTime, ctlBelongsToSession, blockedErrorDecision, canAcceptRemoteStart, oembedStatusDecision, shouldCancelStartForPartnerNotReady, isStaleNowPlaying, isWaitingForStart, shouldRefetchQueueForControl, type BlockedErrorEntry, applyControlBeforeSend, canAdvanceAfterQueueRefresh, canCorrectDrift, canMirrorPlayerPlay, canPlayInRoom, canUseTransport, shouldShowPartnerAwayNotice, clearTimerOnTrackChange, clearTimerRef, controlChangesTrack, controlDelayMs, controlMatchesCurrentTrack, controlSendSucceeded, initialPresenceState, isCurrentAttempt, isLatestControl, belongsToSession, isListenElectedSender, mergePendingQueueControl, nativeStateAction, playerErrorMatchesTrack, playerEventMatchesTrack, shouldCancelStartForAway, shouldCancelUnconfirmedStart, shouldExpireReadyForEmptyQueue, shouldIgnoreRemoteBufferPause, shouldMarkCurrentPlayed, shouldMirrorPlayerState, shouldResetForPreStartPause, shouldResumeAfterBufferReady, shouldResumeAfterRejoin, shouldSignalBufferReady, stampCtl, stopsRoom, updateDeferredLoadForControl, hasSharedStartFor, isNetOnline, isSnapshotRequest, mergePlayedMs, parseRoomSnapshot, partnerCameBackReady, resumePositionMs, shouldAdoptSnapshot, shouldCueAdoptedSnapshot, shouldReconnectOnline, shouldRejectFreshStart, pausedControlPositionMs, isOwnBufferingToast, roomPresenceStatus, shouldPauseForAbsentPartner, absentPausePositionMs, PARTNER_ABSENT_GRACE_MS, shouldCommandLocalPlayer, shouldSeekOnRemotePause, mayAutoPlay, isPartnerMissing, type RoomSnapshot, type BufferReadySignal, type CtlDraft } from '../../src/lib/listenRoomLogic';
import { clockOffset, COUNTDOWN_MS, driftAction, expectedPositionMs, newerCtl, bothReady, youtubeVideoId, type ClockSample, type Ctl, type Presence } from '../../src/lib/listenSync';
import { useQueryClient } from '@tanstack/react-query';
import { useProGate } from '../../src/components/ProMomentSheet';

type FloatingHeart = { id: number; by: string };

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
  const [inviteBusy, setInviteBusy] = useState(false);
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
  const [addFooter, setAddFooter] = useState<AddFooterState | null>(null);
  const rightScrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const playerPosRef = useRef(0); const currentRef = useRef<ListenQueueItem | null>(null); const suppressStateUntilRef = useRef(0); const readyByTapRef = useRef(false);
  const playerReadyRef = useRef(false); const pendingLoadRef = useRef<{ videoId: string; positionMs: number; play: boolean } | null>(null); const startSentRef = useRef<string | null>(null);
  const pendingQueueCtlRef = useRef<Ctl | null>(null); const startedPlaybackSessionRef = useRef<string | null>(null); const endedSessionRef = useRef<string | null>(null);
  const sharedPlaybackSessionRef = useRef<string | null>(null); const readyAttemptRef = useRef(0); const rejoinInFlightRef = useRef(false);
  const queueRef = useRef(queue); queueRef.current = queue; const pendingSnapshotRef = useRef<RoomSnapshot | null>(null); const adoptedSnapshotRef = useRef<RoomSnapshot | null>(null); const adoptSnapshotRef = useRef<(snapshot: RoomSnapshot) => void>(() => {});
  const lastDriftRef = useRef(0); const bufferingTimer = useRef<ReturnType<typeof setTimeout> | null>(null); const bufferPausedRef = useRef(false); const playerBufferingRef = useRef(false); const playedItemRef = useRef<string | null>(null); const startedRef = useRef<string | null>(null);
  const elapsedTrackRef = useRef<string | null>(null); const playedMsRef = useRef(0); const lastTickPositionRef = useRef<number | null>(null); const actuallyPlayingRef = useRef(false);
  const applyCtlRef = useRef<(next: Ctl, local?: boolean, replayPending?: boolean, fromPlayer?: boolean) => void>(() => {}); const runPlaybackRef = useRef<(next: Ctl) => void>(() => {}); const maybeStartRef = useRef<() => void>(() => {}); const updateQueueRef = useRef<() => void>(() => {}); const leaveRef = useRef<() => void>(() => {});
  const channelConnectedRef = useRef(false); useEffect(() => { channelConnectedRef.current = channelConnected; }, [channelConnected]);
  const blockedErrorsRef = useRef<BlockedErrorEntry[]>([]); const autoRetryRef = useRef(0);
  const adoptedAtRef = useRef(0); const rejectedStartRef = useRef<number | null>(null); const connectingRef = useRef(false); const reconnectRef = useRef<() => void>(() => {});
  const absenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null); const heldEndRef = useRef<string | null>(null); const advanceRef = useRef<(positionMs: number) => void>(() => {});
  const resumeAfterBufferRef = useRef<(ready: BufferReadySignal) => void>(() => {});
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
  useEffect(() => () => { clearTimerRef(ctlTimerRef); clearTimerRef(bufferingTimer); clearTimerRef(toastTimerRef); clearTimerRef(absenceTimerRef); pendingLoadRef.current = null; }, []);
  useEffect(() => {
    const layout = `${isWide}:${fold.tabletop}`;
    if (playerLayoutRef.current !== layout) {
      playerLayoutRef.current = layout;
      const item = currentRef.current;
      if (item) {
        const latest = ctlRef.current;
        playerReadyRef.current = false;
        const applies = controlMatchesCurrentTrack(latest?.queueId, item.id);
        const canResume = mayAutoPlay(!!latest?.playing && applies && canPlayInRoom(focusedRef.current, appActiveRef.current)
          && (latest.action === 'start' || canUseTransport(sessionRef.current, startedPlaybackSessionRef.current)), needsRejoinRef.current);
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
    needsRejoinRef.current = false; partnerNeedsRejoinRef.current = false; sharedPlaybackSessionRef.current = null;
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
    clearTimerRef(absenceTimerRef); heldEndRef.current = null;
    rejoinAttemptRef.current += 1; rejoinInFlightRef.current = false;
    clearTimerRef(ctlTimerRef); clearTimerRef(bufferingTimer); bufferPausedRef.current = false;
    pendingLoadRef.current = null; pendingQueueCtlRef.current = null; playedItemRef.current = null; startedPlaybackSessionRef.current = null; actuallyPlayingRef.current = false; lastTickPositionRef.current = null; setCountdown(null); setIsPlaying(false);
    setAddOpen(false);
    player.current?.pause();
    const room = listenChannel.current; listenChannel.current = null;
    if (room) void removeListenChannel(room);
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
  const holdsSharedStart = () => hasSharedStartFor(sessionRef.current, sharedPlaybackSessionRef.current, startedPlaybackSessionRef.current);
  // QA-P2-124: after any reconnect the phone waits for "I'm ready", the same as coming back to the room.
  const enterRejoinState = useCallback(() => {
    clearTimerRef(absenceTimerRef); heldEndRef.current = null;
    if (!hasSharedStartFor(sessionRef.current, sharedPlaybackSessionRef.current, startedPlaybackSessionRef.current)) return;
    clearTimerRef(ctlTimerRef); clearTimerRef(bufferingTimer); bufferPausedRef.current = false; playerBufferingRef.current = false;
    rejoinAttemptRef.current += 1; rejoinInFlightRef.current = false; readyAttemptRef.current += 1;
    needsRejoinRef.current = true; setNeedsReady(true); setLocalReady(false); readyByTapRef.current = false; localPresenceRef.current = null;
    if (pendingLoadRef.current) pendingLoadRef.current = { ...pendingLoadRef.current, play: false };
    actuallyPlayingRef.current = false; lastTickPositionRef.current = null;
    setCountdown(null); player.current?.pause(); setIsPlaying(false);
  }, []);
  const sendSnapshot = useCallback((rejectsStartAt?: number) => {
    const sid = sessionRef.current; const item = currentRef.current; const channel = listenChannel.current;
    if (!sid || !item || !channel || sessionEnded() || !holdsSharedStart()) return;
    const active = ctlRef.current;
    // A pause newer than any adopted snapshot: the local player position is the truth.
    const pausedHere = active?.queueId === item.id && !active.playing && active.sentAt >= adoptedAtRef.current;
    const positionMs = pausedHere ? playerPosRef.current : resumePositionMs(active, adoptedSnapshotRef.current, adoptedAtRef.current, item.id, playerPosRef.current, serverNow());
    const playedMs = elapsedTrackRef.current === item.id ? playedMsRef.current : 0;
    const payload: RoomSnapshot = { sessionId: sid, queueId: item.id, videoId: item.video_id, positionMs, playing: !!active?.playing && active.queueId === item.id, playedMs, ...(rejectsStartAt === undefined ? {} : { rejectsStartAt }) };
    void channel.send({ type: 'broadcast', event: 'room_snapshot', payload });
  }, [serverNow]);
  const adoptSnapshot = useCallback((snapshot: RoomSnapshot) => {
    if (!belongsToSession(snapshot.sessionId, sessionRef.current) || sessionEnded()) return;
    const item = queueRef.current.find((row) => row.id === snapshot.queueId && row.video_id === snapshot.videoId);
    if (!item) {
      pendingSnapshotRef.current = snapshot;
      // An unchanged queue keeps its reference, so also retry from the refetch result.
      if (!coupleId) return;
      const queueKey = listenQk.queueFor(coupleId);
      void qc.refetchQueries({ queryKey: queueKey, exact: true }).then(() => {
        const items = qc.getQueryData<ListenRoomData>(queueKey)?.items;
        if (pendingSnapshotRef.current !== snapshot || !items?.some((row) => row.id === snapshot.queueId && row.video_id === snapshot.videoId)) return;
        queueRef.current = items; adoptSnapshotRef.current(snapshot);
      });
      return;
    }
    pendingSnapshotRef.current = null;
    // QA-P2-128: the partner already shares this song, so drop the 'start' at 0 that this phone just sent.
    const rejected = snapshot.rejectsStartAt;
    const latest = ctlRef.current;
    const dropStart = rejected !== undefined && startSentRef.current === `${snapshot.sessionId}:${snapshot.queueId}` && (!latest || latest.sentAt <= rejected);
    if (dropStart) {
      rejectedStartRef.current = rejected; activeStartAttemptRef.current = null;
      clearTimerRef(ctlTimerRef); setCountdown(null); ctlRef.current = null; setCtl(null);
      startedPlaybackSessionRef.current = snapshot.sessionId; player.current?.pause();
    }
    const adopt = dropStart || shouldAdoptSnapshot(holdsSharedStart(), needsRejoinRef.current, rejoinInFlightRef.current);
    if (adopt || currentRef.current?.id === item.id) {
      playedMsRef.current = mergePlayedMs(elapsedTrackRef.current, playedMsRef.current, item.id, snapshot.playedMs);
      if (elapsedTrackRef.current !== item.id) { lastTickPositionRef.current = null; actuallyPlayingRef.current = false; }
      elapsedTrackRef.current = item.id;
    }
    if (!adopt) return;
    adoptedSnapshotRef.current = snapshot; adoptedAtRef.current = serverNow();
    const cue = shouldCueAdoptedSnapshot(readyByTapRef.current, currentRef.current?.id === item.id);
    currentRef.current = item; setCurrent(item);
    sharedPlaybackSessionRef.current = snapshot.sessionId;
    needsRejoinRef.current = true;
    setNeedsReady(!readyByTapRef.current);
    if (!readyByTapRef.current) setLocalReady(false);
    if (cue || !playerReadyRef.current) pendingLoadRef.current = { videoId: item.video_id, positionMs: Math.max(0, snapshot.positionMs), play: false };
    setIsPlaying(false);
    if (cue && playerReadyRef.current) loadPlayer(item.video_id, Math.max(0, snapshot.positionMs), false);
    maybeStartRef.current();
  }, [coupleId, loadPlayer, qc, serverNow]);
  useEffect(() => { adoptSnapshotRef.current = adoptSnapshot; }, [adoptSnapshot]);
  const sendCtl = useCallback(async (next: CtlDraft, waitForAck = false, startAttempt?: number, rejoinAttempt?: number, fromPlayer = false): Promise<boolean> => {
    if (!listenChannel.current || sessionEnded()) {
      if (next.action === 'start') startSentRef.current = null;
      return false;
    }
    const channel = listenChannel.current;
    const control = stampCtl({ ...next, sessionId: sessionRef.current ?? undefined }, serverNow());
    const startKey = `${sessionRef.current}:${control.queueId}`;
    const cancelUnconfirmedStart = () => {
      if (startAttempt === undefined || !shouldCancelUnconfirmedStart(control.action, isCurrentAttempt(startAttemptRef.current, startAttempt), activeStartAttemptRef.current === startAttempt, startSentRef.current === startKey)) return false;
      const pause = stampCtl({ ...control, action: 'pause', positionMs: playerPosRef.current, playing: false, at: serverNow(), reason: 'left' }, serverNow());
      startSentRef.current = null; activeStartAttemptRef.current = null;
      applyCtlRef.current(pause, true);
      void channel.send({ type: 'broadcast', event: 'ctl', payload: pause }).catch(() => {});
      return true;
    };
    if (applyControlBeforeSend(control.action, waitForAck)) applyCtlRef.current(control, true, false, fromPlayer);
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
  const resumeAfterBufferReady = useCallback((ready: BufferReadySignal) => {
    const song = currentRef.current;
    const sid = sessionRef.current;
    const isLeader = isListenElectedSender(myId, partnerIdRef.current);
    if (!song || !sid || !canMirrorPlayerPlay(
      sid,
      startedPlaybackSessionRef.current,
      needsRejoinRef.current,
      partnerNeedsRejoinRef.current,
      focusedRef.current,
      appActiveRef.current,
    ) || !shouldResumeAfterBufferReady(
      ctlRef.current,
      ready,
      sid,
      startedPlaybackSessionRef.current,
      song.id,
      song.video_id,
      isLeader,
    )) return;
    void sendCtl({
      action: 'play',
      queueId: song.id,
      videoId: song.video_id,
      positionMs: ready.positionMs,
      playing: true,
      at: serverNow(),
      by: myId,
    });
  }, [myId, sendCtl, serverNow]);
  useEffect(() => { resumeAfterBufferRef.current = resumeAfterBufferReady; }, [resumeAfterBufferReady]);
  const runPlayback = useCallback((next: Ctl, fromPlayer = false) => {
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
    if (next.action === 'start' && shouldCancelStartForPartnerNotReady(next, false, serverNow(), partnerPresenceRef.current?.state ?? null)) { resetBeforeSharedStart(); return; }
    if (next.action === 'start' && sessionRef.current) startedPlaybackSessionRef.current = sessionRef.current;
    if (next.action === 'start' && sessionRef.current) {
      sharedPlaybackSessionRef.current = sessionRef.current;
      void listenBegan(sessionRef.current).catch(() => { /* QA-P2-106: minutes fall back to the first played song. */ });
      needsRejoinRef.current = false; partnerNeedsRejoinRef.current = false;
      setNeedsReady(false); setToast(null);
    }
    if (!canPlayInRoom(focusedRef.current, appActiveRef.current)) return;
    const item = currentRef.current;
    if (!item || item.id !== next.queueId) return;
    if (next.action !== 'start' && !canUseTransport(sessionRef.current, startedPlaybackSessionRef.current)) return;
    const position = expectedPositionMs(next, serverNow());
    suppressStateUntilRef.current = Date.now() + 1200;
    // Waiting for "I'm ready": show the right place without playing.
    if (!mayAutoPlay(true, needsRejoinRef.current, next.action)) { loadPlayer(item.video_id, position, false); return; }
    if (!playerReadyRef.current) {
      loadPlayer(item.video_id, position, true);
      return;
    }
    if (next.action === 'start' || next.action === 'next' || next.action === 'skip') player.current?.load(item.video_id, position, true);
    else if (shouldCommandLocalPlayer(fromPlayer)) {
      player.current?.play(position, next.action === 'seek' ? 0 : 1500);
    }
    setIsPlaying(true);
  }, [loadPlayer, serverNow]);
  useEffect(() => { runPlaybackRef.current = runPlayback; }, [runPlayback]);
  const applyCtl = useCallback((next: Ctl, local = false, replayPending = false, fromPlayer = false) => {
    if (sessionEnded()) return;
    if (!ctlBelongsToSession(next.sessionId, sessionRef.current)) return;
    if (replayPending ? pendingQueueCtlRef.current !== next || ctlRef.current !== next : !newerCtl(ctlRef.current, next)) return;
    if (next.action === 'start' && next.by === myId && next.sentAt === rejectedStartRef.current) return;
    if (!local && !replayPending && shouldRejectFreshStart(next, holdsSharedStart(), currentRef.current?.id ?? null)) { sendSnapshot(next.sentAt); return; }
    if (ctlTimerRef.current) clearTimeout(ctlTimerRef.current);
    if (shouldRefetchQueueForControl(next.action, next.reason)) updateQueueRef.current();
    if (!local && !replayPending && next.action === 'start' && !canAcceptRemoteStart(channelConnectedRef.current, readyByTapRef.current || localPresenceRef.current?.state === 'ready', partnerPresenceRef.current?.state ?? null)) return;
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
      if (changed) { playerPosRef.current = next.positionMs ?? 0; setPlayerPos(next.positionMs ?? 0); }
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
    const ownBufferOutstanding = bufferPausedRef.current || playerBufferingRef.current || bufferingTimer.current !== null;
    const keepBufferingPlayer = next.reason === 'buffering' && (local || ownBufferOutstanding);
    const bufferingToast = isOwnBufferingToast(local, ownBufferOutstanding) ? t('listen.waitingOwnVideo') : partnerName ? t('listen.waitingVideo', { name: partnerName }) : t('listen.waitingVideoUnnamed');
    if (!local && shouldIgnoreRemoteBufferPause(next.reason, ownBufferOutstanding)) {
      bufferPausedRef.current = true;
      setToast(bufferingToast);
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
    // Compare with the player's own last position before it is overwritten below.
    const seekPausedPlayer = shouldSeekOnRemotePause(next, local, currentRef.current?.id ?? null, playerPosRef.current, keepBufferingPlayer);
    const pausedAt = pausedControlPositionMs(next, currentRef.current?.id ?? null, keepBufferingPlayer);
    if (pausedAt !== null) { playerPosRef.current = pausedAt; setPlayerPos(pausedAt); }
    if (next.action === 'seek' && !next.playing) {
      actuallyPlayingRef.current = false; lastTickPositionRef.current = null;
      suppressStateUntilRef.current = Date.now() + 1200;
      if (!playerReadyRef.current && currentRef.current) pendingLoadRef.current = { videoId: currentRef.current.video_id, positionMs: next.positionMs, play: false };
      else if (shouldCommandLocalPlayer(fromPlayer)) { player.current?.seekTo(next.positionMs); player.current?.pause(); }
      setIsPlaying(false);
      return;
    }
    if (next.action === 'pause' || !next.playing) {
      clearTimerRef(bufferingTimer); playerBufferingRef.current = false;
      actuallyPlayingRef.current = false; lastTickPositionRef.current = null;
      if (!playerReadyRef.current && currentRef.current) pendingLoadRef.current = updateDeferredLoadForControl(pendingLoadRef.current ?? { videoId: currentRef.current.video_id, positionMs: next.positionMs, play: false }, next);
      suppressStateUntilRef.current = Date.now() + 1200;
      if (seekPausedPlayer) player.current?.seekTo(next.positionMs);
      if (!keepBufferingPlayer && shouldCommandLocalPlayer(fromPlayer)) player.current?.pause();
      setIsPlaying(false);
      if (!local && next.reason === 'left') setToast(partnerName ? t('listen.pausedLeft', { name: partnerName }) : t('listen.pausedLeftUnnamed'));
      if (next.reason === 'buffering') setToast(bufferingToast);
    } else {
      setToast(null);
      runPlayback(next, fromPlayer);
    }
  }, [loadPlayer, myId, partnerName, queue, queueQuery.refetch, resetBeforeSharedStart, runPlayback, sendSnapshot, serverNow, t]);
  useEffect(() => { applyCtlRef.current = applyCtl; }, [applyCtl]);
  // QA-P2-130: the partner vanished without saying so. Pause this phone only, as their 'left' pause would have.
  const pauseForAbsentPartner = useCallback(() => {
    absenceTimerRef.current = null;
    const item = currentRef.current; const sid = sessionRef.current;
    const ended = !!item && heldEndRef.current === item.id;
    heldEndRef.current = null;
    if (!item || !sid || sessionEnded() || awayRef.current
      || !shouldPauseForAbsentPartner(partnerPresenceRef.current?.state ?? null, holdsSharedStart(), !!ctlRef.current?.playing, channelConnectedRef.current)) return;
    const now = serverNow();
    // This player is already here (or at its end), so it needs no seek.
    playerPosRef.current = absentPausePositionMs(playerPosRef.current, ended);
    applyCtlRef.current({ action: 'pause', reason: 'left', queueId: item.id, videoId: item.video_id, positionMs: playerPosRef.current, playing: false, at: now, sentAt: now, by: partnerIdRef.current, sessionId: sid });
  }, [serverNow]);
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
      const positionMs = resumePositionMs(latest, adopted, adoptedAtRef.current, song.id, playerPosRef.current, serverNow());
      void sendCtl({ action: 'play', queueId: song.id, videoId: song.video_id, positionMs, playing: true, at: serverNow(), by: myId }, true, undefined, rejoinAttempt).then((sent) => {
        if (!isCurrentAttempt(rejoinAttemptRef.current, rejoinAttempt)) return;
        rejoinInFlightRef.current = false;
        if (!sent) return;
        needsRejoinRef.current = false; partnerNeedsRejoinRef.current = false;
        setNeedsReady(false); setToast(null);
      });
      return;
    }
    // Once a shared start exists only a resume may follow, never a new 'start' at 0.
    if (sharedPlaybackSessionRef.current === sid) return;
    const key = `${sid}:${song.id}`; if (startSentRef.current === key) return;
    startSentRef.current = key;
    const attempt = ++startAttemptRef.current;
    activeStartAttemptRef.current = attempt;
    void sendCtl({ action: 'start', queueId: song.id, videoId: song.video_id, positionMs: 0, playing: true, at: serverNow() + COUNTDOWN_MS, by: myId }, false, attempt);
  }, [myId, sendCtl, serverNow]);
  useEffect(() => { maybeStartRef.current = maybeStart; }, [maybeStart]);

  // QA-P2-126: declared before the init effect so that on unmount the pause and 'away' go out before the channel is released.
  useEffect(() => () => leaveRef.current(), []);

  useEffect(() => {
    if (!coupleId || !myId || startedRef.current === coupleId) return;
    startedRef.current = coupleId;
    let alive = true;
    let room: any = null;
    let failed = false;
    const failInit = (reason: unknown) => {
      if (!alive || failed || (room && listenChannel.current && listenChannel.current !== room)) return;
      failed = true;
      // QA-P2-389: the new connection joins as 'here', so a ready tap that was still waiting is asked for again.
      if (!holdsSharedStart() && isWaitingForStart(!!currentRef.current, ctlRef.current, sessionRef.current)) resetBeforeSharedStart(false);
      enterRejoinState();
      if (autoRetryRef.current < 2 && !sessionEnded()) {
        // Retry the subscribe quietly before showing an error; the old channel is fully removed first.
        autoRetryRef.current += 1; startedRef.current = null; setChannelConnected(false);
        if (room) { if (listenChannel.current === room) listenChannel.current = null; void removeListenChannel(room); room = null; }
        coupleOff.current?.(); coupleOff.current = null;
        setTimeout(() => { if (alive) setInitAttempt((attempt) => attempt + 1); }, 1200);
        return;
      }
      connectingRef.current = false;
      startedRef.current = null; setInitFailed(true); setError(friendlyError(reason));
      setChannelConnected(false);
      if (room) { if (listenChannel.current === room) listenChannel.current = null; void removeListenChannel(room); room = null; }
      coupleOff.current?.(); coupleOff.current = null;
    };
    connectingRef.current = true;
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
        const acquired = await acquireListenChannel(coupleId, myId);
        if (!alive) { releaseListenChannel(acquired.channel); return; }
        room = acquired.channel; const h = acquired.handlers;
        h.ctl = (message: { payload: unknown }) => applyCtlRef.current(message.payload as Ctl);
        h.buffer_ready = (message: { payload: unknown }) => {
          const payload = message.payload as Partial<BufferReadySignal> | null;
          if (!payload || payload.by !== partnerIdRef.current || typeof payload.sessionId !== 'string'
            || typeof payload.queueId !== 'string' || typeof payload.videoId !== 'string'
            || typeof payload.positionMs !== 'number' || !Number.isFinite(payload.positionMs)) return;
          resumeAfterBufferRef.current(payload as BufferReadySignal);
        };
        h.heart = (message: { payload: unknown }) => {
          const payload = message.payload as { by?: string; videoId?: string; positionMs?: number };
          if (!controlMatchesCurrentTrack(payload.videoId, currentRef.current?.video_id ?? null)) return;
          const id = Date.now() + Math.random(); setHearts((old) => [...old.slice(-7), { id, by: payload.by ?? '' }]);
          setTimeout(() => setHearts((old) => old.filter((heart) => heart.id !== id)), 2600);
        };
        h.room_snapshot = (message: { payload: unknown }) => {
          const snapshot = parseRoomSnapshot(message.payload);
          if (snapshot) adoptSnapshotRef.current(snapshot);
        };
        h.snapshot_request = (message: { payload: unknown }) => {
          if (isSnapshotRequest(message.payload, sessionRef.current, partnerIdRef.current)) sendSnapshot();
        };
        h.presence = () => {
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
          if (presence?.state === 'here' && shouldCancelStartForPartnerNotReady(ctlRef.current, sharedStartExists, serverNow(), presence.state)) resetBeforeSharedStart();
          if (partnerCameBackReady(partnerPresenceRef.current?.state ?? null, presence?.state ?? null, sharedStartExists)) partnerNeedsRejoinRef.current = true;
          if (presence && (presence.state === 'here' || presence.state === 'ready')) {
            if (partnerLeftRef.current) setToast(null);
            partnerLeftRef.current = false;
            const sid = sessionRef.current; const item = currentRef.current; const active = ctlRef.current;
            if (sid && item && canUseTransport(sid, startedPlaybackSessionRef.current) && sharedPlaybackSessionRef.current === sid && active?.queueId === item.id) {
              const key = `${sid}:${presence.userId}:${active.sentAt}`;
              if (lastSnapshotKeyRef.current !== key) {
                lastSnapshotKeyRef.current = key;
                sendSnapshot();
              }
            }
          }
          if (isStaleNowPlaying(!!currentRef.current, holdsSharedStart(), readyByTapRef.current || localPresenceRef.current?.state === 'ready', ctlRef.current, serverNow(), presence?.state ?? null)) resetBeforeSharedStart();
          partnerPresenceRef.current = presence; setPartnerPresence(presence); maybeStartRef.current();
          if (presence && !isPartnerMissing(presence.state)) {
            clearTimerRef(absenceTimerRef);
            const held = heldEndRef.current; heldEndRef.current = null;
            if (held && held === currentRef.current?.id) advanceRef.current(playerPosRef.current);
          } else if (!absenceTimerRef.current && shouldPauseForAbsentPartner(presence?.state ?? null, holdsSharedStart(), !!ctlRef.current?.playing, channelConnectedRef.current)) {
            absenceTimerRef.current = setTimeout(pauseForAbsentPartner, PARTNER_ABSENT_GRACE_MS);
          }
        };
        listenChannel.current = room;
        const onStatus = async (status: string) => {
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
              autoRetryRef.current = 0; connectingRef.current = false; setChannelConnected(true); updateQueueRef.current(); h.presence?.();
              void room.send({ type: 'broadcast', event: 'snapshot_request', payload: { sessionId: sessionRef.current, by: myId } });
            }
            catch (reason) {
              if (!alive || listenChannel.current !== room || !isCurrentAttempt(presenceAttemptRef.current, presenceAttempt)) return;
              failInit(reason);
            }
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') failInit(new Error(status));
        };
        h.status = (status: string) => { void onStatus(status); };
        if (acquired.reused) void onStatus('SUBSCRIBED'); else room.subscribe((status: string) => h.status?.(status));
        // Queue and end events come over the app's shared couple channel; opening couple:{id} here
        // would hand back that same channel, and removing it on leave would cut all realtime.
      } catch (reason) { failInit(reason); }
    })();
    return () => { alive = false; readyAttemptRef.current += 1; if (startedRef.current === coupleId) startedRef.current = null; if (room) { if (listenChannel.current === room) listenChannel.current = null; releaseListenChannel(room); } coupleOff.current?.(); coupleOff.current = null; };
  }, [coupleId, myId, initAttempt]);

  useEffect(() => {
    if (countdown == null || !ctl) return;
    const tick = () => { const left = Math.max(0, Math.ceil((ctl.at - serverNow()) / 1000)); setCountdown(left || null); };
    tick(); const timer = setInterval(tick, 100); return () => clearInterval(timer);
  }, [countdown != null, ctl, serverNow]);

  const leaveRoom = useCallback(() => {
    const song = currentRef.current; const old = ctlRef.current;
    if (awayRef.current) return;
    clearTimerRef(absenceTimerRef); heldEndRef.current = null;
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
    if (!awayRef.current || !canPlayInRoom(focusedRef.current, appActiveRef.current)) return;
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
      setChannelConnected(false); setInitFailed(true); setError(friendlyError(reason));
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
    const control = (action: 'play' | 'pause' | 'seek' | 'skip', pos = playerPosRef.current, reason?: Ctl['reason'], fromPlayer = false) => {
      const item = currentRef.current; if (!item) return false;
      if (action === 'play' && !canMirrorPlayerPlay(sessionRef.current, startedPlaybackSessionRef.current, needsRejoinRef.current, partnerNeedsRejoinRef.current, focusedRef.current, appActiveRef.current)) return false;
      const next: CtlDraft = { action, queueId: item.id, videoId: item.video_id, positionMs: Math.max(0, pos), playing: action === 'play' || (action === 'seek' && !!ctlRef.current?.playing), at: serverNow(), by: myId, ...(reason ? { reason } : {}) };
      sendCtl(next, false, undefined, undefined, fromPlayer);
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

  const advanceAfterEnded = (positionMs: number) => {
    const song = currentRef.current; const sid = sessionRef.current;
    if (!song || !sid) return;
    void listenMark(sid, song.id, 'played').catch((reason) => setError(friendlyError(reason)));
    const next = queue.find((item) => item.id !== song.id);
    if (next) { const who = next.added_by === myId ? t('listen.yourPick') : partnerName ?? t('games.partnerTheyCap'); const version = setToast(t('listen.upNext', { title: next.title, who })); toastTimerRef.current = setTimeout(() => { if (toastAttemptRef.current === version) setToast(null); }, 3000); const nextCtl: CtlDraft = { action: 'next', queueId: next.id, videoId: next.video_id, positionMs: 0, playing: true, at: serverNow() + 3000, by: myId }; sendCtl(nextCtl); updateQueueRef.current(); }
    else { sendCtl({ action: 'skip', queueId: song.id, videoId: song.video_id, positionMs, playing: false, at: serverNow(), by: myId, reason: 'ended' }); setToast(t('listen.queueEmpty')); updateQueueRef.current(); }
  };
  advanceRef.current = advanceAfterEnded;

  const onPlayerEvent = async (event: PlayerEvent) => {
    if (sessionEnded()) return;
    if ((event.type === 'state' || event.type === 'tick' || event.type === 'pausedSeek') && !playerEventMatchesTrack(event.videoId, currentRef.current?.video_id ?? null)) return;
    if (event.type === 'loadFailed') {
      setPlayerLoadFailed(true); playerReadyRef.current = false;
      setIsPlaying(false);
      actuallyPlayingRef.current = false; lastTickPositionRef.current = null;
      const song = currentRef.current; const latest = ctlRef.current;
      if (song) pendingLoadRef.current = { videoId: song.video_id, positionMs: latest?.playing ? expectedPositionMs(latest, serverNow()) : playerPosRef.current, play: mayAutoPlay(!!latest?.playing && canUseTransport(sessionRef.current, startedPlaybackSessionRef.current), needsRejoinRef.current) };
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
        const canResume = mayAutoPlay(pending.play && latestApplies && (latest?.action === 'start' || canUseTransport(sessionRef.current, startedPlaybackSessionRef.current)), needsRejoinRef.current);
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
        const canResume = mayAutoPlay(!!latest?.playing && latest.queueId === currentRef.current.id
          && (latest.action === 'start' || canUseTransport(sessionRef.current, startedPlaybackSessionRef.current)), needsRejoinRef.current);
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
    if (event.type === 'pausedSeek') {
      setPlayerPos(event.positionMs); playerPosRef.current = event.positionMs;
      const item = currentRef.current; const latest = ctlRef.current;
      if (!item) return;
      const allowed = canMirrorPlayerPlay(sessionRef.current, startedPlaybackSessionRef.current, needsRejoinRef.current, partnerNeedsRejoinRef.current, focusedRef.current, appActiveRef.current);
      if (allowed && latest?.queueId === item.id && !latest.playing) { controls('seek', event.positionMs, undefined, true); return; }
      // QA-P2-128: not shareable yet, so keep it for this phone's snapshot and resume.
      if (!holdsSharedStart()) return;
      if (latest?.queueId === item.id) {
        ctlRef.current = { ...latest, positionMs: event.positionMs, playing: false }; setCtl(ctlRef.current);
        adoptedSnapshotRef.current = null;
      } else if (adoptedSnapshotRef.current?.queueId === item.id) {
        adoptedSnapshotRef.current = { ...adoptedSnapshotRef.current, positionMs: event.positionMs, playing: false };
      }
      if (partnerNeedsRejoinRef.current) sendSnapshot();
      return;
    }
    if (event.type === 'error') {
      const song = currentRef.current; const sid = sessionRef.current;
      const errorVideoId = (event as typeof event & { videoId?: string }).videoId;
      if (song && sid && (event.code === 101 || event.code === 150) && playerErrorMatchesTrack(errorVideoId, song.video_id)) {
        const now = Date.now(); const decision = blockedErrorDecision(blockedErrorsRef.current, song.id, now);
        blockedErrorsRef.current = [...blockedErrorsRef.current.filter((entry) => now - entry.at <= 60_000), { trackId: song.id, at: now }];
        if (decision === 'retry') { player.current?.reload(); return; }
        const playerBroken = () => {
          // This phone's player is failing, not the video: keep the shared queue untouched.
          player.current?.pause(); setIsPlaying(false); actuallyPlayingRef.current = false; lastTickPositionRef.current = null; setToast(t('listen.playerTrouble'));
          if (canUseTransport(sid, startedPlaybackSessionRef.current)) sendCtl({ action: 'pause', queueId: song.id, videoId: song.video_id, positionMs: playerPosRef.current, playing: false, at: serverNow(), by: myId });
        };
        if (decision === 'player_broken') { playerBroken(); return; }
        let status: number | null = null;
        try { const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 8000); try { status = (await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${song.video_id}`)}`, { signal: ctrl.signal })).status; } finally { clearTimeout(timer); } } catch { status = null; }
        if (currentRef.current?.id !== song.id || sessionEnded()) return;
        if (oembedStatusDecision(status) !== 'block') { playerBroken(); return; }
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
      // QA-P2-130: never move the queue on while the partner is missing; the grace timer or their return decides.
      if (isPartnerMissing(partnerPresenceRef.current?.state ?? null) && holdsSharedStart()) { heldEndRef.current = currentRef.current?.id ?? null; return; }
      advanceAfterEnded(event.positionMs);
      return;
    }
    if (shouldSignalBufferReady(event.state, bufferPausedRef.current)) {
      bufferPausedRef.current = false;
      const song = currentRef.current;
      const sid = sessionRef.current;
      if (song && sid) {
        const ready: BufferReadySignal = { sessionId: sid, queueId: song.id, videoId: song.video_id, positionMs: event.positionMs, by: myId };
        if (isListenElectedSender(myId, partnerIdRef.current)) resumeAfterBufferReady(ready);
        else {
          const channel = listenChannel.current;
          if (channel) void channel.send({ type: 'broadcast', event: 'buffer_ready', payload: ready })
            .then((status: string) => { if (!controlSendSucceeded(status)) setError(friendlyError(new Error('LISTEN_BROADCAST_FAILED'))); })
            .catch((reason: unknown) => setError(friendlyError(reason)));
        }
      }
      return;
    }
    const latestControl = ctlRef.current;
    if (shouldMirrorPlayerState(event.state, readyByTapRef.current, controlMatchesCurrentTrack(latestControl?.queueId, currentRef.current?.id ?? null), !!latestControl?.playing, suppressStateUntilRef.current, Date.now())) {
      const action = nativeStateAction(event.state); if (!action) return; setIsPlaying(event.state === 'playing');
      const accepted = controls(action, event.positionMs, undefined, true);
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
  const invitePartner = async () => {
    if (inviteBusy) return;
    const name = partnerName ?? t('games.partnerTheyCap');
    setInviteBusy(true); setError(null);
    try {
      await startListen(true);
      setToast(t('listen.inviteSent', { name }));
    } catch (reason) {
      setError(friendlyError(reason));
    } finally {
      setInviteBusy(false);
    }
  };
  const retryPlayer = () => { setPlayerLoadFailed(false); player.current?.reload(); };
  const retryInit = () => {
    const hadSharedStart = canUseTransport(sessionRef.current, startedPlaybackSessionRef.current);
    if (!holdsSharedStart()) resetBeforeSharedStart(false);
    enterRejoinState(); connectingRef.current = true;
    autoRetryRef.current = 0; setError(null); setInitFailed(false); setAddOpen(false); setChannelConnected(false); startedRef.current = null; readyAttemptRef.current += 1; presenceAttemptRef.current += 1; startAttemptRef.current += 1; rejoinAttemptRef.current += 1; rejoinInFlightRef.current = false;
    if (listenChannel.current) { void removeListenChannel(listenChannel.current); listenChannel.current = null; }
    coupleOff.current?.(); coupleOff.current = null;
    localPresenceRef.current = null; partnerPresenceRef.current = null; setPartnerPresence(null); if (!hadSharedStart) startSentRef.current = null;
    setInitAttempt((attempt) => attempt + 1);
  };
  useEffect(() => { reconnectRef.current = retryInit; });
  // QA-P2-124: come back by itself when the network returns.
  useEffect(() => {
    let wasOnline: boolean | null = null;
    return NetInfo.addEventListener((state) => {
      const online = isNetOnline(state);
      const previous = wasOnline; wasOnline = online;
      if (previous === false && online) autoRetryRef.current = 0;
      // While away the channel is muted, not lost.
      const connected = channelConnectedRef.current || (awayRef.current && listenChannel.current?.state === 'joined');
      if (shouldReconnectOnline(previous, online, connected, connectingRef.current, !!endedSessionRef.current && endedSessionRef.current === sessionRef.current)) reconnectRef.current();
    });
  }, []);

  const currentWord = current ? (current.added_by === myId ? t('listen.yourPick') : partnerName ? t('listen.partnerPick', { name: partnerName }) : t('listen.partnerPickUnnamed')) : null;
  const playerView = current ? <View style={{ width: playerWidth, height: playerHeight, minWidth: 200, minHeight: 200, alignSelf: 'center', overflow: 'hidden', borderRadius: radii.md }}><YouTubeRoomPlayer ref={player} width={playerWidth} onEvent={(event: PlayerEvent) => void onPlayerEvent(event)} /></View> : null;
  const dateLine = dateQuery.data?.active ? t('listen.dateNext', { date: new Date(dateQuery.data.next_at).toLocaleString() }) : t('listen.setDate');
  const partnerRawAway = partnerPresence?.state === 'away';
  const partnerAway = shouldShowPartnerAwayNotice(partnerRawAway, sessionId, startedPlaybackSessionRef.current);
  const partnerDisplayName = partnerName ?? t('games.partnerTheyCap');
  const presenceStatus = roomPresenceStatus(isPlaying, partnerPresence?.state ?? null);
  const statusText = !channelConnected
    ? t('listen.connecting')
    : partnerAway
      ? t('listen.paused')
      : presenceStatus === 'inSync'
        ? t('listen.inSyncWith', { name: partnerDisplayName })
        : presenceStatus === 'here'
          ? t('listen.here', { name: partnerDisplayName })
          : t(partnerName ? 'listen.notHereYet' : 'listen.notHereYetUnnamed', partnerName ? { name: partnerName } : undefined);
  const partnerPresent = presenceStatus !== 'absent';
  const statusColor = !channelConnected ? c.surfaceAlt : partnerPresent ? c.mintTint : partnerAway ? c.butterTint : c.surfaceAlt;
  const statusInk = !channelConnected ? c.textMuted : partnerPresent ? c.onMint : partnerAway ? c.onButter : c.textMuted;
  const readyStage = !partnerAway && (current ? needsReady || isWaitingForStart(true, ctl, sessionId) : queue.length > 0);
  const emptyRoom = !current && queue.length === 0;
  const readyPartner = partnerPresence?.state === 'ready' || partnerPresence?.state === 'playing';

  if (summary) return <Screen wide={isWide}><BackRow /><SessionEnded summary={summary} queueRemaining={queue.length} onBack={() => router.replace('/(tabs)/together' as never)} /></Screen>;

  const playerPlaceholder = queue.length > 0 && !current ? <View style={{ width: playerWidth, height: playerHeight, alignSelf: 'center', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderRadius: radii.md, padding: spacing.xl, backgroundColor: c.butterTint }}>
    <Svg width={playerWidth} height={playerHeight} viewBox={`0 0 ${playerWidth} ${playerHeight}`} preserveAspectRatio="none" style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}>
      <Defs><LinearGradient id="listenPlayerGradient" x1="0%" y1="0%" x2="100%" y2="100%"><Stop offset="0%" stopColor={c.butterTint} /><Stop offset="100%" stopColor={c.lavenderTint} /></LinearGradient></Defs>
      <Rect x="0" y="0" width={playerWidth} height={playerHeight} fill="url(#listenPlayerGradient)" />
    </Svg>
    <Headphones size={42} color={c.onLavender} />
    <Text style={{ color: c.onLavender, fontFamily: fonts.bold, fontSize: 15, textAlign: 'center' }}>{t('listen.playerTap')}</Text>
  </View> : null;
  const playerStatus = <View style={{ alignItems: 'center', gap: spacing.xs }}>
    {countdown != null ? <Text accessibilityLiveRegion="polite" style={{ color: c.link, fontFamily: fonts.number, fontSize: 32, textAlign: 'center' }}>{t('listen.countdown', { count: countdown })}</Text> : null}
    {toast && !partnerAway ? <Body muted>{toast}</Body> : null}
    {hearts.length ? <View accessibilityLabel={t('listen.heartsStrip')} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}><Heart size={15} color={c.primary} /><Text style={{ color: c.link, fontFamily: fonts.bold }}>{hearts.length}</Text></View> : null}
  </View>;
  const statusPill = <View style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.md, minHeight: 32, borderRadius: 16, backgroundColor: statusColor }}>
    <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: channelConnected && partnerPresent ? c.success : channelConnected && partnerAway ? c.warning : c.textMuted }} />
    <Text numberOfLines={1} style={{ color: statusInk, fontFamily: fonts.bold, fontSize: 13 }}>{statusText}</Text>
  </View>;
  const header = <View style={{ gap: spacing.xs, paddingBottom: spacing.md }}>
    {current
      ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <BackRow />
        <H1 style={{ flex: 1, marginBottom: 0, fontSize: 24, lineHeight: 30 }}>{t('listen.hubTitle')}</H1>
      </View>
      : <>
        <BackRow />
        <H1 style={{ marginBottom: spacing.xs }}>{t('listen.hubTitle')}</H1>
      </>}
    {statusPill}
    {initFailed ? <View style={{ gap: spacing.xs }}>
      {error ? <Text accessibilityRole="alert" style={{ color: c.warning }}>{error}</Text> : null}
      <Button title={t('games.tryAgain')} variant="ghost" onPress={retryInit} />
    </View> : null}
  </View>;
  const readyCard = <Card quiet style={{ gap: spacing.md, marginBottom: 0 }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
      <Clock3 size={20} color={c.link} />
      <Text style={{ color: c.text, fontFamily: fonts.bold, fontSize: 17 }}>{t('listen.readyCardTitle')}</Text>
    </View>
    <View style={{ gap: spacing.sm }}>
      {[
        { key: 'you', name: t('listen.readyYou'), ready: localReady, status: localReady ? t('listen.readyState') : t('listen.notYet') },
        { key: 'partner', name: partnerDisplayName, ready: readyPartner, status: readyPartner ? t('listen.readyState') : !channelConnected ? t('listen.checking') : !partnerPresence || partnerRawAway ? partnerName ? t('listen.notHereYet', { name: partnerName }) : t('listen.notHereYetUnnamed') : t('listen.notYet') },
      ].map((row) => <View key={row.key} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm }}>
        <Text style={{ color: c.text, fontFamily: fonts.medium, fontSize: 14 }}>{row.name}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
          <View style={{ width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: row.ready ? c.mintTint : c.surfaceAlt }}>
            {row.ready ? <Check size={14} color={c.success} /> : <Clock3 size={14} color={c.textMuted} />}
          </View>
          <Text style={{ color: row.ready ? c.success : c.textMuted, fontFamily: fonts.medium, fontSize: 13 }}>{row.status}</Text>
        </View>
      </View>)}
    </View>
    <Body muted>{t('listen.readyHint')}</Body>
  </Card>;
  const awayNotice = <Card quiet style={{ gap: spacing.sm, marginBottom: 0, backgroundColor: c.butterTint }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
      <Moon size={18} color={c.onButter} />
      <Text style={{ flex: 1, color: c.onButter, fontFamily: fonts.bold, fontSize: 15 }}>{t('listen.partnerLeftNotice', { name: partnerDisplayName })}</Text>
    </View>
  </Card>;
  const emptyState = <View style={{ gap: spacing.md }}>
    <Card quiet style={{ alignItems: 'center', gap: spacing.sm, padding: spacing.xl, marginBottom: 0 }}>
      <Headphones size={32} color={c.link} />
      <Text style={{ color: c.text, fontFamily: fonts.bold, fontSize: 20, textAlign: 'center' }}>{t('listen.emptyRoomTitle')}</Text>
      <Body muted style={{ textAlign: 'center' }}>{t('listen.emptyRoomBody', { name: partnerDisplayName })}</Body>
    </Card>
    <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: c.skyTint, marginBottom: 0 }}>
      <Phone size={20} color={c.onSky} />
      <Body style={{ flex: 1, color: c.onSky }}>{t('listen.callTip')}</Body>
    </Card>
  </View>;
  const noteCard = current?.note ? <Card quiet style={{ gap: spacing.xs, backgroundColor: c.lavenderTint, marginBottom: 0 }}>
    <Text style={{ color: c.onLavender, fontFamily: fonts.bold, fontSize: 11, letterSpacing: 0.6 }}>{currentWord?.toLocaleUpperCase()}</Text>
    <Text style={{ color: c.onLavender, fontFamily: fonts.display, fontSize: 17 }}>{t('listen.noteQuote', { note: current.note })}</Text>
  </Card> : null;
  const transportControls = current && !readyStage && !partnerAway ? <View style={{ gap: spacing.md }}>
    <View style={{ gap: spacing.xs }}>
      <Text style={{ color: c.textMuted, fontFamily: fonts.bold, fontSize: 11, letterSpacing: 0.6 }}>{t('listen.nowPlaying').toLocaleUpperCase()}</Text>
      <Text numberOfLines={2} style={{ color: c.text, fontFamily: fonts.display, fontSize: 22 }}>{current.title}</Text>
      {!current.note ? <Text style={{ color: c.textMuted, fontFamily: fonts.medium, fontSize: 13 }}>{currentWord}</Text> : null}
    </View>
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.md }}>
      <PressableScale accessibilityRole="button" accessibilityLabel={t('listen.skip')} disabled={!canUseTransport(sessionId, startedPlaybackSessionRef.current) || needsRejoinRef.current || partnerNeedsRejoinRef.current} onPress={() => void skip()} style={{ width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surface, borderWidth: 1.5, borderColor: c.border }}>
        <SkipForward size={20} color={c.text} />
      </PressableScale>
      <PressableScale accessibilityRole="button" accessibilityLabel={isPlaying ? t('listen.pause') : t('listen.play')} disabled={!isPlaying && (!canUseTransport(sessionId, startedPlaybackSessionRef.current) || needsRejoinRef.current || partnerNeedsRejoinRef.current)} onPress={() => controls(isPlaying ? 'pause' : 'play')} style={{ width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center', backgroundColor: c.primary }}>
        {isPlaying ? <Pause size={24} color={c.onPrimary} /> : <Play size={24} color={c.onPrimary} />}
      </PressableScale>
      <PressableScale accessibilityRole="button" accessibilityLabel={t('listen.heart')} onPress={() => void heart()} style={{ width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: c.blushTint, borderWidth: 1.5, borderColor: c.primary }}>
        <Heart size={20} color={c.primary} />
      </PressableScale>
    </View>
  </View> : null;
  const addSongPanel = addOpen ? <AddSongPanel scrollRef={rightScrollRef} onFooter={setAddFooter} onClose={() => setAddOpen(false)} onAdded={() => { setAddOpen(false); updateQueueRef.current(); }} /> : null;
  const rightContent = <View style={{ gap: spacing.md, paddingHorizontal: isWide ? spacing.md : 0, paddingVertical: spacing.md, paddingBottom: spacing.xl }}>
    {addOpen ? addSongPanel : <>
      {emptyRoom ? emptyState : null}
      {partnerAway ? awayNotice : null}
      {partnerAway && toast ? <Card quiet style={{ gap: spacing.xs, backgroundColor: c.blushTint, marginBottom: 0 }}><Body style={{ color: c.onBlush }}>{toast}</Body></Card> : null}
      {readyStage ? readyCard : null}
      {noteCard}
      {transportControls}
      {queue.length ? <RoomQueue queue={queue.filter((item) => item.id !== current?.id)} nextPick={nextPick} myId={myId} partnerName={partnerName} onChanged={updateQueue} onError={setError} /> : null}
      {current && !partnerAway ? <Button title={t('listen.addSong')} variant="ghost" onPress={() => setAddOpen(true)} /> : null}
      {current && !partnerAway ? <Button title={t('listen.endSession')} variant="ghost" onPress={() => void endSession()} /> : null}
    </>}
    {playerLoadFailed ? <View style={{ gap: spacing.xs }}><Body muted>{t('listen.playerLoadFailed')}</Body><Button title={t('listen.retryPlayer')} variant="ghost" onPress={retryPlayer} /></View> : null}
    {error && !initFailed ? <Text accessibilityRole="alert" style={{ color: c.warning }}>{error}</Text> : null}
    <View style={{ gap: spacing.xs }}>
      <PressableScale accessibilityRole="button" accessibilityLabel={t('listen.jamTitle')} onPress={openJam} style={{ minHeight: 74 }}><Card quiet style={{ marginBottom: 0 }}><Text style={{ color: c.text, fontFamily: fonts.bold, fontSize: 16 }}>{t('listen.jamTitle')}</Text><Body muted>{t('listen.jamSubtitle')}</Body></Card></PressableScale>
      <PressableScale accessibilityRole="button" accessibilityLabel={dateLine} onPress={() => router.push('/listen/date' as never)} style={{ minHeight: 60 }}><Card quiet style={{ marginBottom: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}><Clock3 size={18} color={c.link} /><Text style={{ flex: 1, color: c.text, fontFamily: fonts.bold, fontSize: 14 }}>{dateLine}</Text></Card></PressableScale>
      <PressableScale accessibilityRole="button" accessibilityLabel={t('listen.history.title')} onPress={() => router.push('/listen/history' as never)} style={{ minHeight: 60 }}><Card quiet style={{ marginBottom: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}><History size={18} color={c.link} /><Text style={{ flex: 1, color: c.text, fontFamily: fonts.bold, fontSize: 14 }}>{t('listen.history.title')}</Text></Card></PressableScale>
    </View>
    {current ? <Text style={{ color: c.textMuted, fontFamily: fonts.medium, fontSize: 12 }}>{t('listen.roomFooter', { name: partnerDisplayName })}</Text> : null}
  </View>;
  const scrollRight = <ScrollView ref={rightScrollRef} style={{ flex: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1 }}>{rightContent}</ScrollView>;
  const leftContent = <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.md }}>
    {playerView ?? playerPlaceholder}
    {current ? playerStatus : null}
  </View>;
  const body = isWide
    ? <View style={{ flex: 1, flexDirection: 'row' }}>
      <View style={{ flex: 1 }}>{leftContent}</View>
      <View style={{ width: spacing.lg }} />
      <View style={{ flex: 1 }}>{scrollRight}</View>
    </View>
    : <View style={{ flex: 1 }}>
      {current || playerPlaceholder ? <View style={{ height: fold.tabletop ? '48%' : undefined, alignItems: 'center', justifyContent: 'center', gap: spacing.md, paddingVertical: spacing.md }}>{playerView ?? playerPlaceholder}{current ? playerStatus : null}</View> : null}
      {scrollRight}
    </View>;
  const fixedActions = addOpen ? (addFooter ? <View style={{ gap: spacing.sm, paddingTop: spacing.sm }}>
    {addFooter.error ? <Text accessibilityRole="alert" style={{ fontFamily: fonts.medium, fontSize: 14, color: c.warning }}>{addFooter.error}</Text> : null}
    <Button title={addFooter.label} onPress={addFooter.onPress} disabled={addFooter.disabled} />
  </View> : null) : partnerAway
    ? <View style={{ gap: spacing.sm, paddingTop: spacing.sm }}>
      <Button title={t('listen.keepWaiting')} variant="ghost" onPress={() => void ready()} />
      <Button title={t('listen.endForNow')} variant="ghost" onPress={() => void endSession()} />
    </View>
    : readyStage
      ? <View style={{ paddingTop: spacing.sm }}>
        <Button title={!channelConnected ? t('listen.connecting') : localReady ? t('listen.waitingForPartner', { name: partnerDisplayName }) : t('listen.ready')} disabled={!channelConnected || localReady} onPress={() => void ready()} />
      </View>
      : emptyRoom
        ? <View style={{ gap: spacing.sm, paddingTop: spacing.sm }}>
          <Button title={t('listen.addSong')} onPress={() => setAddOpen(true)} />
          {channelConnected && partnerPresence && !partnerRawAway ? null : <Button title={inviteBusy ? t('listen.connecting') : t('listen.invite', { name: partnerDisplayName })} variant="ghost" disabled={inviteBusy} onPress={() => void invitePartner()} />}
        </View>
        : null;

  // QA-P2-82: Android is edge-to-edge and no longer resizes for the keyboard, so shrink the room like LadderBoard does
  // (iOS pads, same as LadderBoard).
  return <Screen wide={isWide}>
    <KeyboardAvoid style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      {header}
      {body}
      {fixedActions}
    </KeyboardAvoid>
    {roomFocused && appActive ? <ListenKeepAwake /> : null}
    <JamSheet visible={jamOpen} partnerName={partnerName} onClose={() => setJamOpen(false)} />
    {gate.sheet}
  </Screen>;
}
