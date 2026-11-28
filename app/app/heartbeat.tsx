// F2: heartbeat recorder sheet. Tap a rhythm for up to 10 s / 32 taps, preview it as haptics, send.
import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useMyCouple } from '../src/lib/AppProvider';
import { queueHeartbeat } from '../src/lib/data';
import { MAX_EVENTS, MAX_MS, normalizeHeartbeat, patternDurationMs, type RawTap } from '../src/lib/delight/heartbeat';
import { friendlyError } from '../src/lib/errors';
import { HeartPulse } from '../src/components/HeartPulse';
import { Body, Button, H1, Screen } from '../src/ui';
import { useTheme } from '../src/theme/useTheme';
import { spacing, fonts } from '../src/theme/tokens';
import { playPattern } from '../modules/couple-haptics';

export default function HeartbeatRecorder() {
  const { c } = useTheme();
  const router = useRouter();
  const { data: pair } = useMyCouple();
  const [taps, setTaps] = useState<RawTap[]>([]);
  const [recording, setRecording] = useState(false);
  const [beat, setBeat] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const downAt = useRef(0);
  const startAt = useRef(0);
  const stopTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stop = () => { setRecording(false); if (stopTimer.current) clearTimeout(stopTimer.current); };
  const previewTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
const later = (fn: () => void, ms: number) => { previewTimers.current.push(setTimeout(fn, ms)); };
useEffect(() => () => { if (stopTimer.current) clearTimeout(stopTimer.current); previewTimers.current.forEach(clearTimeout); previewTimers.current = []; }, []);

  const onDown = () => {
    if (!recording) { setTaps([]); setRecording(true); startAt.current = Date.now(); stopTimer.current = setTimeout(stop, MAX_MS); }
    downAt.current = Date.now();
    setBeat((b) => b + 1);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  };
  const onUp = () => {
    if (!recording && !downAt.current) return;
    const now = Date.now();
    setTaps((prev) => {
      if (prev.length >= MAX_EVENTS || downAt.current - startAt.current > MAX_MS) return prev;
      const next = [...prev, { t_ms: downAt.current - startAt.current, dur_ms: now - downAt.current, intensity: 0.8 }];
      if (next.length >= MAX_EVENTS) stop();
      return next;
    });
  };

  const pattern = normalizeHeartbeat(taps);
  const preview = () => {
    if (!playPattern(pattern)) pattern.forEach((e) => later(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {}), e.t_ms));
    pattern.forEach((e) => later(() => setBeat((b) => b + 1), e.t_ms));
  };
  const send = async () => {
    setBusy(true); setErr(null);
    try { await queueHeartbeat(pattern); router.back(); } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  };

  return (
    <Screen>
      <H1>Send a heartbeat</H1>
      <Body muted>{`Tap a rhythm for up to ${MAX_MS / 1000} seconds. ${pair?.partner?.display_name ?? 'Your person'} will feel it when they open it.`}</Body>
      <Pressable onPressIn={onDown} onPressOut={onUp} accessibilityRole="button" accessibilityLabel="Tap your rhythm" style={{ alignItems: 'center', marginVertical: spacing.xl }}>
        <HeartPulse beat={beat} />
      </Pressable>
      <Text style={{ color: c.textMuted, textAlign: 'center', marginBottom: spacing.lg, fontFamily: fonts.semibold }}>
        {pattern.length ? `${pattern.length} beats · ${(patternDurationMs(pattern) / 1000).toFixed(1)} s` : recording ? 'Recording…' : 'Tap the heart to begin'}
      </Text>
      <View>
        <Button title="Preview" variant="ghost" onPress={preview} disabled={!pattern.length} />
        <Button title="Send" onPress={send} disabled={!pattern.length || busy} />
        <Button title="Start over" variant="ghost" onPress={() => { stop(); setTaps([]); }} disabled={!taps.length && !recording} />
      </View>
      {err && <Body style={{ color: c.warning }}>{err}</Body>}
    </Screen>
  );
}
