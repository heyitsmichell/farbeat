// Morning voice: record up to 30 s, listen back, queue it for the partner's wake-up. Nothing ever autoplays.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { createAudioPlayer, RecordingPresets, setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus, useAudioRecorder, useAudioRecorderState, type AudioPlayer } from 'expo-audio';
import Svg, { Rect } from 'react-native-svg';
import { useAuth, useMyCouple } from '../src/lib/AppProvider';
import { useTick, useVoiceActions, useVoices } from '../src/lib/togetherHooks';
import { useUses24h } from '../src/lib/clockFormat';
import { clampVoiceMs, deliverLabel, formatDuration, hearsAtLine, nextWake, voiceLongEnough, VOICE_MAX_MS } from '../src/lib/stepD';
import { uploadLocalFile } from '../src/lib/storageUpload';
import { voiceUrl } from '../src/lib/togetherApi';
import { getPermission, openAppSettings, voiceGate } from '../src/lib/permissions';
import { friendlyError } from '../src/lib/errors';
import { useProGate } from '../src/components/ProMomentSheet';
import { BackRow } from '../src/components/PlaceholderScreen';
import { Body, Button, Caption, Card, H1, PressableScale, Screen } from '../src/ui';
import { haptics } from '../src/theme/haptics';
import { useTheme } from '../src/theme/useTheme';
import { fonts, radii, spacing } from '../src/theme/tokens';
import { goBack } from '../src/lib/goBack';

const BARS = 40;
type Phase = 'idle' | 'recording' | 'review' | 'sending' | 'sent';
// A still, gentle wave for a voice that is waiting (its real levels are not kept), R15-48
const STILL_WAVE = Array.from({ length: BARS }, (_, i) => 0.3 + 0.35 * Math.abs(Math.sin(i * 0.9)) + 0.2 * Math.abs(Math.sin(i * 2.3)));
const level = (db?: number) => (db == null ? 0.15 : Math.min(1, Math.max(0.08, (db + 55) / 55)));

export default function Voice() {
  const { c } = useTheme();
  const router = useRouter();
  const { mic } = useLocalSearchParams<{ mic?: string }>();
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const voices = useVoices();
  const act = useVoiceActions();
  const gate = useProGate();
  const now = new Date(useTick(30_000));
  const use24 = useUses24h();
  const name = pair?.partner?.display_name ?? 'your person';
  const theirTz = pair?.partner?.timezone ?? 'UTC';

  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true });
  const rs = useAudioRecorderState(recorder, 100);
  const [phase, setPhase] = useState<Phase>('idle');
  const [denied, setDenied] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [uri, setUri] = useState<string | null>(null);
  const [ms, setMs] = useState(0);
  const [levels, setLevels] = useState<number[]>(() => Array(BARS).fill(0.1));
  const stopping = useRef(false);

  const player = useAudioPlayer(uri ? { uri } : null);
  const ps = useAudioPlayerStatus(player);
  // R15-48: the voice already waiting for the partner (played from storage, not the local file)
  const [qPlayer, setQPlayer] = useState<AudioPlayer | null>(null);
  const [qPlaying, setQPlaying] = useState(false);
  useEffect(() => () => { qPlayer?.remove(); }, [qPlayer]);

  // Level bars follow the recorder's metering (a gentle ripple if the device reports none).
  useEffect(() => {
    if (phase !== 'recording') return;
    setLevels((l) => [...l.slice(1), rs.metering != null ? level(rs.metering) : 0.2 + 0.15 * Math.abs(Math.sin(Date.now() / 260))]);
  }, [rs.durationMillis, rs.metering, phase]);

  const stop = useCallback(async () => {
    if (stopping.current) return;
    stopping.current = true;
    try {
      const d = clampVoiceMs(rs.durationMillis || recorder.currentTime * 1000);
      await recorder.stop();
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      if (recorder.uri && voiceLongEnough(d)) { setUri(recorder.uri); setMs(d); setPhase('review'); haptics.select(); }
      else { setPhase('idle'); setErr('That was a bit short. Try again with a few words.'); }
    } catch (e) { setPhase('idle'); setErr(friendlyError(e)); }
    stopping.current = false;
  }, [recorder, rs.durationMillis]);

  useEffect(() => { if (phase === 'recording' && rs.durationMillis >= VOICE_MAX_MS) void stop(); }, [phase, rs.durationMillis, stop]);

  const start = async () => {
    setErr(null);
    if (!gate.check('voice')) return; // the first one is free; after that, a Pro moment
    const action = voiceGate(await getPermission('microphone'));
    if (action === 'pre-ask') { router.push('/permission/microphone'); return; }
    if (action === 'denied') { setDenied(true); router.push({ pathname: '/permission/microphone', params: { denied: '1' } }); return; }
    setDenied(false);
    try {
      player.pause();
      qPlayer?.pause(); setQPlaying(false);
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      setLevels(Array(BARS).fill(0.1));
      setUri(null);
      setPhase('recording');
      haptics.select();
    } catch (e) { setErr(friendlyError(e)); }
  };

  // Back from the pre-ask with the microphone allowed: start right away.
  useEffect(() => {
    if (mic === 'granted' && phase === 'idle') void start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mic]);

  const listen = () => {
    if (ps.playing) { player.pause(); return; }
    if (ps.didJustFinish || ps.currentTime >= (ps.duration || 1) - 0.05) void player.seekTo(0);
    player.play();
  };
  const rerecord = () => { player.pause(); setUri(null); setMs(0); setPhase('idle'); setErr(null); };

  const send = async () => {
    const userId = session?.user.id; const coupleId = pair?.couple.id;
    if (!uri || !userId || !coupleId) return;
    player.pause();
    setPhase('sending'); setErr(null);
    try {
      const path = await uploadLocalFile('voices', coupleId, userId, uri, 'm4a', 'audio/mp4');
      await act.queue(path, clampVoiceMs(ms));
      haptics.vibeSent();
      setPhase('sent');
      void voices.refetch();
    } catch (e) { haptics.gentleFailure(); setPhase('review'); if (!gate.handleError(e)) setErr(friendlyError(e)); }
  };

  const queued = useMemo(() => (voices.data ?? []).find((v) => v.sender_id === session?.user.id && !v.released_at && !v.superseded_at), [voices.data, session?.user.id]);
  const queuedLine = queued ? deliverLabel(queued.deliver_after, now, theirTz, use24) : null;
  const waiting = phase === 'idle' && !!queued; // R15-48: reopened while a voice is queued
  const listenQueued = async () => {
    if (!queued) return;
    setErr(null);
    try {
      if (qPlayer && qPlaying) { qPlayer.pause(); setQPlaying(false); return; }
      const url = await voiceUrl(queued.storage_path);
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      qPlayer?.remove();
      const p = createAudioPlayer({ uri: url });
      p.addListener('playbackStatusUpdate', (st) => { if (st.didJustFinish) setQPlaying(false); });
      setQPlayer(p); setQPlaying(true); p.play();
    } catch (e) { setQPlaying(false); setErr(friendlyError(e)); }
  };

  const barW = 6; const gap = 1.5; const w = BARS * (barW + gap);
  const status = phase === 'recording' ? `Recording · ${formatDuration(rs.durationMillis)}` : phase === 'review' || phase === 'sending' ? `Ready · ${formatDuration(ms)}` : phase === 'sent' ? 'On its way' : waiting && queued ? `Your good morning is waiting · ${formatDuration(queued.duration_ms)}` : 'Say good morning';
  const big = (label: string, hint: string, onPress: () => void, filled: boolean) => (
    <PressableScale onPress={onPress} haptic accessibilityLabel={label} accessibilityHint={hint} style={{ width: 96, height: 96, borderRadius: 48, backgroundColor: filled ? c.primary : c.surface, borderWidth: 3, borderColor: c.primary, alignItems: 'center', justifyContent: 'center' }}>
      {filled ? <View style={{ width: 30, height: 30, borderRadius: 8, backgroundColor: c.onPrimary }} /> : <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: c.primary }} />}
    </PressableScale>
  );
  const playedFrac = phase === 'review' && ps.playing && ps.duration ? ps.currentTime / ps.duration : 1;

  return (
    <Screen>
      <BackRow />
      <View style={{ alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 6, borderRadius: radii.pill, backgroundColor: c.surface, borderWidth: 1.5, borderColor: c.border, marginTop: spacing.sm }}>
        <Text accessibilityLiveRegion="polite" style={{ fontFamily: fonts.bold, fontSize: 13, color: c.text }}>{queuedLine ?? deliverLabel(nextWake(now, theirTz), now, theirTz, use24)}</Text>
      </View>
      <H1 style={{ marginTop: spacing.md }}>{`The first thing ${name} hears`}</H1>
      <Body muted style={{ marginTop: 4 }}>{`If ${name} sleeps in, it waits. Nothing plays out loud unless they tap.`}</Body>

      <Card style={{ marginTop: spacing.lg, alignItems: 'center', paddingVertical: spacing.xl }}>
        <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.display, fontSize: 22, color: c.text }}>{status}</Text>
        <Svg width={w} height={54} style={{ marginTop: spacing.md }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {(waiting ? STILL_WAVE : levels).map((l, i) => {
            const h = Math.max(4, l * 50);
            const on = phase === 'recording' || phase === 'sent' || i / BARS <= playedFrac;
            return <Rect key={i} x={i * (barW + gap)} y={(54 - h) / 2} width={barW} height={h} rx={3} fill={c.primary} opacity={on ? 1 : 0.25} />;
          })}
        </Svg>
        {waiting && queued ? <Caption style={{ marginTop: spacing.md, textAlign: 'center' }}>{`${hearsAtLine(name, queued.deliver_after, now, theirTz, use24)}. Recording again replaces it.`}</Caption> : null}
        {!waiting && (phase === 'idle' || phase === 'recording') ? <View style={{ marginTop: spacing.lg }}>
          {phase === 'idle' ? big('Start recording', 'Up to 30 seconds', () => void start(), false) : null}
          {phase === 'recording' ? big('Stop recording', 'Finish your voice note', () => void stop(), true) : null}
        </View> : null}
        {!waiting && (phase === 'idle' || phase === 'recording') ? <Caption style={{ marginTop: spacing.sm }}>{phase === 'idle' ? 'Up to 30 seconds · tap to start' : 'Tap to stop'}</Caption> : null}
      </Card>

      {denied ? (
        <Card quiet style={{ marginTop: spacing.md }}>
          <Body>{`No worries. Farbeat only uses the microphone to record the short note you leave for ${name}. You can turn it on in Settings whenever you like.`}</Body>
          <View style={{ marginTop: spacing.sm }}><Button title="Open Settings" variant="ghost" onPress={() => void openAppSettings()} /></View>
        </Card>
      ) : null}
      {err ? <Text accessibilityRole="alert" style={{ marginTop: spacing.md, fontFamily: fonts.semibold, fontSize: 14, color: c.warning }}>{err}</Text> : null}

      {waiting ? (
        <View style={{ marginTop: spacing.lg, gap: spacing.sm }}>
          <Button title={qPlaying ? 'Pause' : 'Listen back'} variant="ghost" onPress={() => void listenQueued()} />
          <Button title="Record a new one" variant="ghost" onPress={() => void start()} />
        </View>
      ) : null}
      {phase === 'review' || phase === 'sending' ? (
        <View style={{ marginTop: spacing.lg, gap: spacing.sm }}>
          <Button title={ps.playing ? 'Pause' : 'Listen back'} variant="ghost" onPress={listen} disabled={phase === 'sending'} />
          <Button title={phase === 'sending' ? 'Sending…' : `Wake ${name} with this`} onPress={() => void send()} disabled={phase === 'sending'} />
          <Button title="Record again" variant="ghost" onPress={rerecord} disabled={phase === 'sending'} />
        </View>
      ) : null}
      {phase === 'sent' ? (
        <View style={{ marginTop: spacing.lg, gap: spacing.sm }}>
          <Body style={{ textAlign: 'center' }}>{`Saved. ${name} hears it when they wake up.`}</Body>{/* R15-49: the pill above already says when */}
          <Button title="Done" onPress={() => goBack()} />
        </View>
      ) : null}
      {gate.sheet}
    </Screen>
  );
}
