// Film up to 60 seconds, look at it, send it. Nothing leaves the phone before Send. Dark in every look, like a camera.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, ScrollView, Text, View, useWindowDimensions, Platform } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Camera, CameraView } from 'expo-camera';
import { useKeepAwake } from 'expo-keep-awake';
import { Lightbulb, RefreshCw, Video, VideoOff, X, Zap } from 'lucide-react-native';
import { useAuth, useMyCouple } from '../../src/lib/AppProvider';
import { useT } from '../../src/i18n';
import { mapState, openAppSettings } from '../../src/lib/permissions';
import { cameraStep, clampVideoMs, clock, MIN_FREE_BYTES, secondsLeft, VIDEO_BITRATE, VIDEO_MAX_MS, VIDEO_MIN_MS, type CameraStep, recordedMs } from '../../src/lib/videoLogic';
import { freeBytes, saveRecording, useVideoState } from '../../src/lib/videoSend';
import type { VideoDraft } from '../../src/lib/videoOutbox';
import { goBack } from '../../src/lib/goBack';
import { haptics } from '../../src/theme/haptics';
import { fonts, radii, spacing } from '../../src/theme/tokens';
import { Body, Button, Chip, PressableScale, Screen } from '../../src/ui';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { Sheet } from '../../src/components/visit/Sheet';
import { VideoReview } from '../../src/components/video/VideoReview';
import { DARK, DarkButton } from '../../src/components/video/Dark';

const IDEAS = [0, 1, 2, 3, 4, 5, 6, 7] as const;
function KeepAwake() { useKeepAwake(); return null; }

export default function RecordVideo() {
  const t = useT();
  const state = useVideoState();
  const [draft, setDraft] = useState<VideoDraft | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { reply } = useLocalSearchParams<{ reply?: string }>();

  if (draft) return <VideoReview key={draft.id} draft={draft} notice={notice} onAgain={() => { setDraft(null); setNotice(null); }} />;
  if (state.data && !state.data.enabled) return <Screen><BackRow /><Body style={{ marginTop: spacing.xl, textAlign: 'center' }}>{t('video.list.off')}</Body></Screen>;
  return <Recorder replyTo={reply ?? null} onDone={(d, why) => { setNotice(why); setDraft(d); }} />;
}

function Recorder({ replyTo, onDone }: { replyTo: string | null; onDone: (d: VideoDraft, notice: string | null) => void }) {
  const t = useT();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const name = pair?.partner?.display_name ?? null;
  const camera = useRef<CameraView>(null);
  const [step, setStep] = useState<CameraStep | null>(null);
  const [facing, setFacing] = useState<'front' | 'back'>('front');
  const [light, setLight] = useState(false);
  const [ready, setReady] = useState(false);
  const [recording, setRecording] = useState(false);
  const [ms, setMs] = useState(0);
  const [ideas, setIdeas] = useState(false);
  const [idea, setIdea] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);
  const [cameraKey, setCameraKey] = useState(0);
  const run = useRef({ busy: false, ms: 0, at: 0, startedAt: 0, stoppedAt: null as number | null, leaving: false });

  const look = useCallback(async (asked: boolean) => {
    const [cam, mic] = await Promise.all([Camera.getCameraPermissionsAsync(), Camera.getMicrophonePermissionsAsync()]);
    setStep((s) => (asked || s !== 'silent' ? cameraStep(mapState(cam), mapState(mic), asked) : mapState(mic) === 'granted' ? 'camera' : s));
  }, []);
  const ask = async () => {
    try { await Camera.requestCameraPermissionsAsync(); await Camera.requestMicrophonePermissionsAsync(); } finally { await look(true); }
  };
  const stop = useCallback(() => { try { camera.current?.stopRecording(); } catch { /* it had already stopped */ } }, []);

  useEffect(() => {
    void look(false);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') { if (!run.current.busy) void look(false); return; }
      if (s === 'background' && run.current.busy) stop();
    });
    const r = run.current;
    return () => { sub.remove(); if (r.busy) { r.leaving = true; stop(); } };
  }, [look, stop]);

  const start = async () => {
    const userId = session?.user.id; const coupleId = pair?.couple.id;
    if (!camera.current || !ready || run.current.busy || !userId || !coupleId) return;
    if (freeBytes() < MIN_FREE_BYTES) { setErr(t('video.record.full')); return; }
    run.current = { busy: true, ms: 0, at: 0, startedAt: Date.now(), stoppedAt: null, leaving: false };
    setErr(null); setMs(0); setRecording(true);
    try {
      const out = await camera.current.recordAsync({ maxDuration: VIDEO_MAX_MS / 1000, progressUpdateInterval: 0.25, codec: 'avc1' });
      const r = run.current;
      const length = recordedMs(r, Date.now());
      if (r.leaving) return;
      if (!out?.uri || length < VIDEO_MIN_MS) { setErr(t('video.record.short')); return; }
      haptics.select();
      onDone(saveRecording(userId, { uri: out.uri, coupleId, ms: clampVideoMs(length), replyTo }),
        length >= VIDEO_MAX_MS - 300 ? t('video.record.limit') : r.stoppedAt ? null : t('video.record.interrupted'));
    } catch {
      // Android rejects a recording that ends before its first frame.
      if (!run.current.leaving) setErr(Date.now() - run.current.startedAt < 1500 ? t('video.record.short') : t('video.record.unavailable'));
    } finally { run.current.busy = false; setRecording(false); setLight(false); }
  };

  const flip = () => {
    setReady(false); setLight(false); setFacing((f) => (f === 'front' ? 'back' : 'front'));
    // iOS says it is ready only when the camera first opens, so open a new one (QA-P1-183).
    if (Platform.OS === 'ios') setCameraKey((k) => k + 1);
  };

  // The camera needs a moment after the tap (over a second on iPhone): say so until something is really being filmed (QA-P2-190).
  const status = ms > 0 ? t('video.record.recording', { time: clock(ms) }) : t('video.record.starting');
  const press = () => { if (recording) { run.current.stoppedAt ??= Date.now(); stop(); } else void start(); };

  const big = fontScale > 1.3;
  const label = { fontFamily: fonts.bold, fontSize: 13, color: DARK.text } as const;
  const closeButton = (
    <PressableScale onPress={() => goBack()} accessibilityLabel={t('video.close')} style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: step === 'camera' || step === 'silent' ? DARK.chip : DARK.button, alignItems: 'center', justifyContent: 'center' }}>
      <X size={20} color={DARK.text} strokeWidth={2.6} />
    </PressableScale>
  );

  if (step !== 'camera' && step !== 'silent') {
    const off = step === 'denied';
    const Icon = off ? VideoOff : Video;
    return (
      <View style={{ flex: 1, backgroundColor: DARK.bg, paddingTop: insets.top + 16, paddingBottom: Math.max(insets.bottom, 16) + 8, paddingHorizontal: 20 }}>
        <StatusBar style="light" />
        <View style={{ alignSelf: 'flex-start' }}>{closeButton}</View>
        {step ? <>
          <ScrollView contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, paddingVertical: spacing.lg }}>
            <View style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: DARK.button, alignItems: 'center', justifyContent: 'center' }}><Icon size={40} color={DARK.pink} strokeWidth={2.2} /></View>
            <Text accessibilityRole="header" maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.display, fontSize: 28, lineHeight: 36, color: DARK.text, textAlign: 'center', marginTop: spacing.sm }}>{off ? t('video.permission.offTitle') : t('video.permission.title')}</Text>
            <Text style={{ fontFamily: fonts.medium, fontSize: 16, lineHeight: 22, color: DARK.muted, textAlign: 'center' }}>{off ? (name ? t('video.permission.offName', { name }) : t('video.permission.offThey')) : t('video.permission.body')}</Text>
          </ScrollView>
          <View style={{ gap: spacing.md }}>
            {off ? <>
              <DarkButton title={t('video.permission.settings')} primary onPress={() => void openAppSettings()} />
              <DarkButton title={t('video.permission.voice')} onPress={() => router.replace('/voice')} />
            </> : <DarkButton title={t('video.permission.continue')} primary onPress={() => void ask()} />}
          </View>
        </> : null}
      </View>
    );
  }

  const left = secondsLeft(ms);
  const round = (Icon: typeof Zap, text: string, a11y: string, onPress: () => void, on = false) => (
    <PressableScale onPress={onPress} accessibilityLabel={a11y} accessibilityState={on ? { selected: true } : undefined} style={{ alignItems: 'center', gap: 6, minWidth: 64 }}>
      <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: on ? DARK.text : DARK.button, alignItems: 'center', justifyContent: 'center' }}><Icon size={22} color={on ? DARK.bg : DARK.text} strokeWidth={2.4} /></View>
      <Text maxFontSizeMultiplier={1.3} style={label}>{text}</Text>
    </PressableScale>
  );
  return (
    <View style={{ flex: 1, backgroundColor: DARK.bg }}>
      <StatusBar style="light" />
      {recording ? <KeepAwake /> : null}
      <View style={{ flex: 1, overflow: 'hidden' }}>
        {broken ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.xl }}>
            <Text accessibilityRole="alert" style={{ fontFamily: fonts.semibold, fontSize: 16, color: DARK.text, textAlign: 'center' }}>{t('video.record.unavailable')}</Text>
            <DarkButton title={t('video.record.tryAgain')} onPress={() => { setBroken(false); setReady(false); setCameraKey((k) => k + 1); }} />
          </View>
        ) : (
          <CameraView key={cameraKey} ref={camera} style={{ flex: 1 }} mode="video" facing={facing} mirror={facing === 'front'} mute={step === 'silent'} enableTorch={light && facing === 'back'}
            videoQuality="720p" videoBitrate={VIDEO_BITRATE} videoStabilizationMode={Platform.OS === 'ios' ? 'standard' : 'auto'} onCameraReady={() => setReady(true)} onMountError={() => setBroken(true)}
            onRecordingProgress={(e) => { const d = e.duration * 1000; if (d > 0 && !run.current.ms) haptics.select(); run.current.ms = d; run.current.at = Date.now(); setMs(d); }} />
        )}
        {!ready && !broken ? <ActivityIndicator color={DARK.text} style={{ position: 'absolute', top: '50%', alignSelf: 'center' }} /> : null}
      </View>
      <View pointerEvents="box-none" style={{ position: 'absolute', top: insets.top + 16, left: 20, right: 20, minHeight: 44, justifyContent: 'center', alignItems: 'center' }}>
        {recording ? null : <View style={{ position: 'absolute', left: 0, top: 0 }}>{closeButton}</View>}
        <View accessible accessibilityLabel={recording ? status : undefined} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: '70%', borderRadius: radii.pill, backgroundColor: DARK.chip, paddingHorizontal: 20, minHeight: 38 }}>
          {recording && ms > 0 ? <View style={{ width: 11, height: 11, borderRadius: 6, backgroundColor: DARK.red }} /> : null}
          <Text numberOfLines={1} maxFontSizeMultiplier={1.5} style={{ fontFamily: fonts.bold, fontSize: 16, color: DARK.text, fontVariant: ['tabular-nums'] }}>{recording ? status : name ? t('video.record.forName', { name }) : t('video.record.forThey')}</Text>
        </View>
      </View>

      <View style={{ backgroundColor: DARK.bg, paddingHorizontal: 20, paddingTop: spacing.lg, paddingBottom: Math.max(insets.bottom, 12) + 12, gap: spacing.md }}>
        {!recording && !broken ? (
          <PressableScale onPress={() => setIdeas(true)} accessibilityLabel={idea ?? t('video.record.idea')} containerStyle={{ position: 'absolute', top: -60, alignSelf: 'center' }} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, borderRadius: radii.pill, paddingHorizontal: 20, backgroundColor: DARK.chipSolid }}>
            <Lightbulb size={18} color="#FFD79A" strokeWidth={2.4} />
            <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.bold, fontSize: 15, color: DARK.text }}>{idea ?? t('video.record.idea')}</Text>
          </PressableScale>
        ) : null}
        {recording ? <>
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ height: 6, borderRadius: 3, backgroundColor: DARK.track, overflow: 'hidden' }}><View style={{ height: 6, borderRadius: 3, width: `${Math.min(100, (ms / VIDEO_MAX_MS) * 100)}%`, backgroundColor: DARK.bar }} /></View>
          <Text accessibilityLiveRegion={left <= 5 ? 'polite' : 'none'} maxFontSizeMultiplier={1.6} style={{ fontFamily: fonts.medium, fontSize: 14, color: left <= 5 ? DARK.bar : DARK.muted, textAlign: 'center' }}>{t('video.record.left', { count: left })}</Text>
        </> : <View>
          <Text maxFontSizeMultiplier={1.4} style={{ fontFamily: fonts.bold, fontSize: 17, color: DARK.text, textAlign: 'center' }}>{t('video.record.tap')}</Text>
          {err || !big ? <Text accessibilityRole={err ? 'alert' : undefined} style={{ fontFamily: err ? fonts.bold : fonts.medium, fontSize: 14, lineHeight: 20, color: err ? DARK.pink : DARK.muted, textAlign: 'center' }}>{err ?? (step === 'silent' ? t('video.record.silentHint') : t('video.record.hint'))}</Text> : null}
        </View>}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: recording ? 'center' : 'space-between', paddingHorizontal: spacing.lg }}>
          {recording ? null : round(RefreshCw, t('video.record.flip'), t('video.record.flip'), flip)}
          <View style={{ alignItems: 'center', gap: 6 }}>
            <PressableScale onPress={press} disabled={!ready || broken} accessibilityLabel={recording ? t('video.record.stop') : t('video.record.start')}
              style={{ width: 84, height: 84, borderRadius: 42, borderWidth: 4, borderColor: DARK.text, alignItems: 'center', justifyContent: 'center', opacity: ready && !broken ? 1 : 0.5 }}>
              <View style={recording ? { width: 32, height: 32, borderRadius: 8, backgroundColor: DARK.red } : { width: 64, height: 64, borderRadius: 32, backgroundColor: DARK.red }} />
            </PressableScale>
            {recording ? <Text onPress={press} accessible={false} importantForAccessibility="no" maxFontSizeMultiplier={1.3} style={{ ...label, fontSize: 15, paddingHorizontal: 16 }}>{t('video.record.stop')}</Text> : null}
          </View>
          {recording ? null : facing === 'back' ? round(Zap, t('video.record.light'), light ? t('video.record.lightOn') : t('video.record.light'), () => setLight((l) => !l), light) : <View style={{ width: 64 }} />}
        </View>
      </View>

      <Sheet visible={ideas} title={t('video.record.idea')} onClose={() => setIdeas(false)}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {IDEAS.map((i) => { const text = t(`video.ideas.${i}` as never); return <Chip key={i} label={text} selected={idea === text} onPress={() => { setIdea(text); setIdeas(false); }} />; })}
        </View>
        <Button title={t('video.close')} variant="ghost" onPress={() => setIdeas(false)} />
      </Sheet>
    </View>
  );
}
