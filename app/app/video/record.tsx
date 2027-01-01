// Film up to 60 seconds, look at it, send it. Nothing leaves the phone before Send. Dark in every look, like a camera.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, BackHandler, ScrollView, Text, View, useWindowDimensions, Platform } from 'react-native';
import { useLocalSearchParams, useRouter, useIsFocused } from 'expo-router';
import { AppStatusBar } from '../../src/components/AppStatusBar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { Camera, CameraView } from 'expo-camera';
import { useKeepAwake } from 'expo-keep-awake';
import { Images, Lightbulb, RefreshCw, Video, VideoOff, X, Zap } from 'lucide-react-native';
import { useAuth, useMyCouple } from '../../src/lib/AppProvider';
import { useT } from '../../src/i18n';
import { mapState, openAppSettings } from '../../src/lib/permissions';
import { cameraStep, clampVideoMs, clock, MIN_FREE_BYTES, secondsLeft, TABLE_MAX, VIDEO_HIGH, VIDEO_MAX_MS, VIDEO_MIN_MS, VIDEO_NORMAL, type CameraStep, recordedMs } from '../../src/lib/videoLogic';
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
import { useVideoLayout } from '../../src/components/video/VideoStage';
import { VideoFailed, VideoTrim, VideoWait } from '../../src/components/video/VideoTrim';
import { fitRecording, forgetPicked, isTooBig, pickVideo, reportPickError, type PickedVideo } from '../../src/lib/videoPick';
import { useHighQuality } from '../../src/lib/videoQuality';
import { Mochi } from '../../src/components/Mochi';
import { AuthTitle } from '../../src/components/AuthBits';
import { SHORT_MAX } from '../../src/lib/windowClass';
import { useMochiColours } from '../../src/lib/mochiColours';

const IDEAS = [0, 1, 2, 3, 4, 5, 6, 7] as const;
function KeepAwake() { useKeepAwake(); return null; }

export default function RecordVideo() {
  const { me: mochiMe, meWear } = useMochiColours();
  const t = useT();
  const router = useRouter();
  const state = useVideoState();
  const [draft, setDraft] = useState<VideoDraft | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { reply } = useLocalSearchParams<{ reply?: string }>();
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const [picked, setPicked] = useState<PickedVideo | null>(null);
  const [chosen, setChosen] = useState(false);
  const [pickErr, setPickErr] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [filming, setFilming] = useState(false);
  const pick = useRef(0);
  const choose = async () => {
    if (waiting) return;
    const mine = ++pick.current;
    // Shown under the picker already: the phone first copies the whole video, and that can take a while.
    setPickErr(null); setWaiting(true);
    try {
      const p = await pickVideo();
      if (mine !== pick.current) { if (p) forgetPicked(p); return; }
      if (p) setPicked((old) => { if (old && old.uri !== p.uri) forgetPicked(old); return p; });
    } catch (e) {
      reportPickError(e);
      if (mine === pick.current) setPickErr(t('video.pick.failed'));
    } finally { if (mine === pick.current) setWaiting(false); }
  };
  const stopWaiting = useCallback(() => { pick.current++; setWaiting(false); }, []);
  useEffect(() => () => { pick.current++; }, []);
  useEffect(() => {
    if (!waiting) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { stopWaiting(); return true; });
    return () => sub.remove();
  }, [waiting, stopWaiting]);
  const wait = waiting ? <VideoWait overlay line={t('video.pick.fetching')} onCancel={stopWaiting} /> : null;
  const ready = useCallback((clip: { uri: string; ms: number }) => {
    const userId = session?.user.id; const coupleId = pair?.couple.id;
    setPicked(null);
    if (!userId || !coupleId) return;
    setNotice(null); setChosen(true);
    setDraft(saveRecording(userId, { uri: clip.uri, coupleId, ms: clip.ms, replyTo: reply ?? null }));
  }, [session?.user.id, pair?.couple.id, reply]);

  if (draft) return <VideoReview key={draft.id} draft={draft} notice={notice} chosen={chosen} onAgain={() => { setDraft(null); setNotice(null); setChosen(false); if (chosen) void choose(); }} />;
  if (picked) return <View style={{ flex: 1 }}><VideoTrim key={picked.uri} picked={picked} onReady={ready} note={pickErr} onAnother={() => void choose()} onClose={() => setPicked(null)} />{wait}</View>;
  if (state.data && !state.data.enabled) return <Screen><BackRow /><Body style={{ marginTop: spacing.xl, textAlign: 'center' }}>{t('video.list.off')}</Body></Screen>;
  // Never while filming: leaving the camera would throw the recording away.
  if (state.data?.paused && !filming) return (
    <Screen>
      <BackRow />
      <ScrollView contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md }}>
        <Mochi mood="happy" color={mochiMe} wear={meWear} size={100} />
        <AuthTitle size={32}>{t('video.pausedTitle')}</AuthTitle>
        <Body muted style={{ textAlign: 'center' }}>{t('video.paused')}</Body>
      </ScrollView>
      <Button title={t('video.pausedSee')} variant="ghost" onPress={() => router.replace('/video' as never)} />
    </Screen>
  );
  if (pickErr && !waiting) return <VideoFailed line={pickErr} onAnother={() => void choose()} onClose={() => setPickErr(null)} />;
  return <View style={{ flex: 1 }}><Recorder replyTo={reply ?? null} onFilming={setFilming} onChoose={() => void choose()} onDone={(d, why) => { setNotice(why); setDraft(d); }} />{wait}</View>;
}

function Recorder({ replyTo, onFilming, onChoose, onDone }: { replyTo: string | null; onFilming: (on: boolean) => void; onChoose: () => void; onDone: (d: VideoDraft, notice: string | null) => void }) {
  const t = useT();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused(); // a covered page must not keep the status bar light
  const { fontScale, width, height } = useWindowDimensions();
  // Unfolded: picture on the left, controls near the right thumb (Figma 204:2357). Folding while filming only moves things.
  // Half-folded on a table: camera above the hinge, everything to touch below it (Figma 237:1759, 237:1819).
  const layout = useVideoLayout();
  const table = layout.kind === 'table';
  const wide = !table && width >= 600 && height >= SHORT_MAX;
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const name = pair?.partner?.display_name ?? null;
  const camera = useRef<CameraView>(null);
  const [step, setStep] = useState<CameraStep | null>(null);
  const [facing, setFacing] = useState<'front' | 'back'>('front');
  const [light, setLight] = useState(false);
  const [ready, setReady] = useState(false);
  const [recording, setRecording] = useState(false);
  useEffect(() => { onFilming(recording); }, [recording, onFilming]);
  const [ms, setMs] = useState(0);
  const [ideas, setIdeas] = useState(false);
  const [idea, setIdea] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);
  const [cameraKey, setCameraKey] = useState(0);
  const [fitting, setFitting] = useState(false);
  // The quality is fixed while filming; a change before that opens the camera again.
  const wanted = useHighQuality();
  const [high, setHigh] = useState(wanted);
  useEffect(() => {
    if (recording || wanted === high) return;
    setReady(false); setHigh(wanted); setCameraKey((k) => k + 1);
  }, [wanted, high, recording]);
  const make = high ? VIDEO_HIGH : VIDEO_NORMAL;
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
      let uri = out.uri;
      if (isTooBig(uri, make.bitrate)) { setFitting(true); uri = await fitRecording(uri, length, make); }
      onDone(saveRecording(userId, { uri, coupleId, ms: clampVideoMs(length), replyTo }),
        length >= VIDEO_MAX_MS - 300 ? t('video.record.limit') : r.stoppedAt ? null : t('video.record.interrupted'));
    } catch {
      // Android rejects a recording that ends before its first frame.
      if (!run.current.leaving) setErr(Date.now() - run.current.startedAt < 1500 ? t('video.record.short') : t('video.record.unavailable'));
    } finally { run.current.busy = false; setRecording(false); setFitting(false); setLight(false); }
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
      <View style={{ flex: 1, backgroundColor: DARK.bg, paddingTop: insets.top + 16, paddingBottom: Math.max(insets.bottom, 16) + 8, paddingLeft: 20 + insets.left, paddingRight: 20 + insets.right }}>
        {focused ? <AppStatusBar style="light" /> : null}
        <View style={{ alignSelf: 'flex-start' }}>{closeButton}</View>
        {step ? <>
          <ScrollView contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, paddingVertical: spacing.lg }}>
            <View style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: DARK.button, alignItems: 'center', justifyContent: 'center' }}><Icon size={40} color={DARK.pink} strokeWidth={2.2} /></View>
            <Text accessibilityRole="header" maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.display, fontSize: 28, lineHeight: 36, color: DARK.text, textAlign: 'center', marginTop: spacing.sm }}>{off ? t('video.permission.offTitle') : t('video.permission.title')}</Text>
            <Text style={{ fontFamily: fonts.medium, fontSize: 16, lineHeight: 22, color: DARK.muted, textAlign: 'center' }}>{off ? (name ? t('video.permission.offName', { name }) : t('video.permission.offThey')) : t('video.permission.body')}</Text>
          </ScrollView>
          <View style={{ gap: spacing.md }}>
            {off ? <>
              <DarkButton title={t('video.pick.choose')} primary onPress={onChoose} />
              <DarkButton title={t('video.permission.voice')} onPress={() => router.replace('/voice')} />
              <DarkButton title={t('video.permission.settings')} onPress={() => void openAppSettings()} />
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
  const flipButton = round(RefreshCw, t('video.record.flip'), t('video.record.flip'), flip);
  const lightButton = facing === 'back' ? round(Zap, t('video.record.light'), light ? t('video.record.lightOn') : t('video.record.light'), () => setLight((l) => !l), light) : null;
  const shutter = (
    <View style={{ alignItems: 'center', gap: 6 }}>
      <PressableScale onPress={press} disabled={!ready || broken} accessibilityLabel={recording ? t('video.record.stop') : t('video.record.start')}
        style={{ width: 84, height: 84, borderRadius: 42, borderWidth: 4, borderColor: DARK.text, alignItems: 'center', justifyContent: 'center', opacity: ready && !broken ? 1 : 0.5 }}>
        <View style={recording ? { width: 32, height: 32, borderRadius: 8, backgroundColor: DARK.red } : { width: 64, height: 64, borderRadius: 32, backgroundColor: DARK.red }} />
      </PressableScale>
      {recording ? <Text onPress={press} accessible={false} importantForAccessibility="no" maxFontSizeMultiplier={1.3} style={{ ...label, fontSize: 15, paddingHorizontal: 16 }}>{t('video.record.stop')}</Text> : null}
    </View>
  );
  const problem = err;
  const words = recording ? (
    <View style={{ alignSelf: 'stretch', gap: spacing.md }}>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ height: 6, borderRadius: 3, backgroundColor: DARK.track, overflow: 'hidden' }}><View style={{ height: 6, borderRadius: 3, width: `${Math.min(100, (ms / VIDEO_MAX_MS) * 100)}%`, backgroundColor: DARK.bar }} /></View>
      <Text accessibilityLiveRegion={left <= 5 ? 'polite' : 'none'} maxFontSizeMultiplier={1.6} style={{ fontFamily: fonts.medium, fontSize: 14, color: left <= 5 ? DARK.bar : DARK.muted, textAlign: 'center' }}>{t('video.record.left', { count: left })}</Text>
    </View>
  ) : (
    <View>
      <Text maxFontSizeMultiplier={1.4} style={{ fontFamily: fonts.bold, fontSize: 17, color: DARK.text, textAlign: 'center' }}>{t('video.record.tap')}</Text>
      {problem || !big ? <Text accessibilityRole={problem ? 'alert' : undefined} style={{ fontFamily: problem ? fonts.bold : fonts.medium, fontSize: 14, lineHeight: 20, color: problem ? DARK.pink : DARK.muted, textAlign: 'center' }}>{problem ?? (step === 'silent' ? t('video.record.silentHint') : t(wide ? 'video.record.hintShort' : 'video.record.hint'))}</Text> : null}
    </View>
  );
  const chooseButton = (
    <PressableScale onPress={() => { setErr(null); onChoose(); }} accessibilityLabel={t('video.pick.choose')} containerStyle={{ alignSelf: 'center' }} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 16 }}>
      {wide ? null : <Images size={18} color={DARK.pink} strokeWidth={2.4} />}
      <Text maxFontSizeMultiplier={1.5} style={{ fontFamily: fonts.bold, fontSize: 15, color: DARK.pink }}>{t('video.pick.choose')}</Text>
    </PressableScale>
  );
  const ideaButton = (
    <PressableScale onPress={() => setIdeas(true)} accessibilityLabel={idea ?? t('video.record.idea')} containerStyle={table ? { alignSelf: 'center' } : { position: 'absolute', top: -60, alignSelf: 'center' }} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, borderRadius: radii.pill, paddingHorizontal: 20, backgroundColor: table ? DARK.bg : DARK.chipSolid }}>
      <Lightbulb size={18} color="#FFD79A" strokeWidth={2.4} />
      <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.bold, fontSize: 15, color: DARK.text }}>{idea ?? t('video.record.idea')}</Text>
    </PressableScale>
  );
  // The picture runs edge to edge; what sits on it keeps clear of the sides (beside the controls, only the left one).
  const overRight = wide ? 0 : insets.right;
  // On a table every part keeps its slot while filming, so the shutter does not move.
  const side64 = (button: React.ReactNode) => <View style={{ minWidth: 64, marginTop: 14 }}>{recording ? null : button}</View>;
  return (
    <View style={{ flex: 1, backgroundColor: DARK.bg, flexDirection: wide ? 'row' : 'column' }}>
      {focused ? <AppStatusBar style="light" /> : null}
      {recording ? <KeepAwake /> : null}
      <View style={[{ overflow: 'hidden' }, layout.kind === 'table' ? { height: layout.top } : { flex: 1 }]}>
        {broken ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.xl, paddingLeft: spacing.xl + insets.left, paddingRight: spacing.xl + overRight }}>
            <Text accessibilityRole="alert" style={{ fontFamily: fonts.semibold, fontSize: 16, color: DARK.text, textAlign: 'center' }}>{t('video.record.unavailable')}</Text>
            <DarkButton title={t('video.record.tryAgain')} onPress={() => { setBroken(false); setReady(false); setCameraKey((k) => k + 1); }} />
          </View>
        ) : (
          <CameraView key={cameraKey} ref={camera} style={{ flex: 1 }} mode="video" facing={facing} mirror={facing === 'front'} mute={step === 'silent'} enableTorch={light && facing === 'back'}
            videoQuality={high ? '1080p' : '720p'} videoBitrate={make.bitrate} videoStabilizationMode={Platform.OS === 'ios' ? 'standard' : 'auto'} onCameraReady={() => setReady(true)} onMountError={() => setBroken(true)}
            onRecordingProgress={(e) => { const d = e.duration * 1000; if (d > 0 && !run.current.ms) haptics.select(); run.current.ms = d; run.current.at = Date.now(); setMs(d); }} />
        )}
        {!ready && !broken ? <ActivityIndicator color={DARK.text} style={{ position: 'absolute', top: '50%', alignSelf: 'center' }} /> : null}
        {/* The status bar and top buttons stay readable over a bright picture (QA-P2-234). */}
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top + 88 }}>
          <Svg width="100%" height="100%">
            <Defs><LinearGradient id="recordTop" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#000000" stopOpacity={0.55} /><Stop offset="0.5" stopColor="#000000" stopOpacity={0.3} /><Stop offset="1" stopColor="#000000" stopOpacity={0} /></LinearGradient></Defs>
            <Rect x="0" y="0" width="100%" height="100%" fill="url(#recordTop)" />
          </Svg>
        </View>
        <View pointerEvents="box-none" style={{ position: 'absolute', top: insets.top + 16, left: 20 + insets.left, right: 20 + overRight, minHeight: 44, justifyContent: 'center', alignItems: 'center' }}>
          {recording ? null : <View style={{ position: 'absolute', left: 0, top: 0 }}>{closeButton}</View>}
          {wide && !recording ? null : <View accessible accessibilityLabel={recording ? status : undefined} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: '70%', borderRadius: radii.pill, backgroundColor: DARK.chip, paddingHorizontal: 20, minHeight: 38 }}>
            {recording && ms > 0 ? <View style={{ width: 11, height: 11, borderRadius: 6, backgroundColor: DARK.red }} /> : null}
            <Text numberOfLines={1} maxFontSizeMultiplier={1.5} style={{ fontFamily: fonts.bold, fontSize: 16, color: DARK.text, fontVariant: ['tabular-nums'] }}>{recording ? status : name ? t('video.record.forName', { name }) : t('video.record.forThey')}</Text>
          </View>}
        </View>
      </View>
      {layout.kind === 'table' ? (
        <ScrollView style={{ flex: 1, marginTop: layout.band, marginLeft: insets.left, marginRight: insets.right }} showsVerticalScrollIndicator={false}
          contentContainerStyle={{ width: '100%', maxWidth: TABLE_MAX + 40, alignSelf: 'center', paddingHorizontal: 20, paddingTop: spacing.lg, paddingBottom: Math.max(insets.bottom, 12) + 4, gap: spacing.md }}>
          <View style={{ minHeight: 44 }}>{!recording && !broken ? ideaButton : null}</View>
          <View style={{ minHeight: 56 * Math.min(Math.max(fontScale, 1), 1.6), justifyContent: 'center' }}>{words}</View>
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', paddingHorizontal: spacing.xxl * 2 }}>
            {side64(flipButton)}
            {shutter}
            {side64(lightButton)}
          </View>
          {recording ? null : chooseButton}
        </ScrollView>
      ) : wide ? (
        <ScrollView style={{ flexGrow: 0, width: 220 + insets.right, backgroundColor: DARK.bg }} showsVerticalScrollIndicator={false}
          contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'space-evenly', gap: spacing.lg, paddingHorizontal: 16, paddingTop: insets.top + 24, paddingBottom: Math.max(insets.bottom, 12) + 12, paddingRight: 16 + insets.right }}>
          {recording ? null : <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: DARK.text, textAlign: 'center' }}>{name ? t('video.record.forName', { name }) : t('video.record.forThey')}</Text>}
          {recording ? null : lightButton}
          {recording ? null : flipButton}
          <View style={{ alignSelf: 'stretch', alignItems: 'center', gap: spacing.md }}>{shutter}{words}</View>
          {recording ? null : <View style={{ alignItems: 'center', gap: spacing.md }}>
            <PressableScale onPress={() => setIdeas(true)} accessibilityLabel={idea ?? t('video.record.idea')} style={{ minHeight: 44, justifyContent: 'center' }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: '#FFD79A', textAlign: 'center' }}>{idea ?? t('video.record.idea')}</Text>
            </PressableScale>
            {chooseButton}
          </View>}
        </ScrollView>
      ) : (
        <View style={{ backgroundColor: DARK.bg, paddingLeft: 20 + insets.left, paddingRight: 20 + insets.right, paddingTop: spacing.lg, paddingBottom: Math.max(insets.bottom, 12) + 4, gap: spacing.md }}>
          {!recording && !broken ? ideaButton : null}
          {words}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: recording ? 'center' : 'space-between', paddingHorizontal: spacing.lg }}>
            {recording ? null : flipButton}
            {shutter}
            {recording ? null : lightButton ?? <View style={{ width: 64 }} />}
          </View>
          {recording ? null : chooseButton}
        </View>
      )}

      {fitting ? <VideoWait overlay line={t('video.pick.fetching')} /> : null}
      <Sheet visible={ideas} title={t('video.record.idea')} onClose={() => setIdeas(false)}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {IDEAS.map((i) => { const text = t(`video.ideas.${i}` as never); return <Chip key={i} label={text} selected={idea === text} onPress={() => { setIdea(text); setIdeas(false); }} />; })}
        </View>
        <Button title={t('video.close')} variant="ghost" onPress={() => setIdeas(false)} />
      </Sheet>
    </View>
  );
}
