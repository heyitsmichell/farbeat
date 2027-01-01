// A video chosen from the phone. Up to 60 seconds: made ready at once. Longer: "Pick your minute" first.
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { AccessibilityInfo, BackHandler, Image, PanResponder, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { useEvent, useEventListener } from 'expo';
import { useKeepAwake } from 'expo-keep-awake';
import { useVideoPlayer, VideoView } from 'expo-video';
import { Play, X } from 'lucide-react-native';
import { cancelClip, onClipProgress } from '../../../modules/video-clip';
import { useT } from '../../i18n';
import { clampVideoMs, clipPart, clock, MIN_FREE_BYTES, needsTrim, partFrame, partStart, VIDEO_HIGH, VIDEO_MAX_MS, VIDEO_MIN_MS, VIDEO_NORMAL, SIDE_PAD } from '../../lib/videoLogic';
import { CONTENT_MAX } from '../../lib/windowClass';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { pictureSize, useVideoLayout, VideoStage } from './VideoStage';
import { forgetPicked, makeClip, stripStills, type PickedVideo } from '../../lib/videoPick';
import { ENDED_WITHIN_S, useRepaintFrame } from '../../lib/useRepaintFrame';
import { useTopWhenLocked } from '../../lib/useTopWhenLocked';
import { useHighQuality } from '../../lib/videoQuality';
import { freeBytes } from '../../lib/videoSend';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii, spacing } from '../../theme/tokens';
import { AuthTitle } from '../AuthBits';
import { Body, Button, H1, IconButton, PressableScale, Screen } from '../../ui';
import { Mochi } from '../Mochi';
import { useMochiColours } from '../../lib/mochiColours';

const STILLS = 10;
const STEP_MS = 5000;
function KeepAwake() { useKeepAwake(); return null; }

/** Something is happening, with a way out. `overlay`: laid over the page while the phone hands over a chosen video. */
export function VideoWait({ line, overlay, onCancel }: { line: string; overlay?: boolean; onCancel?: () => void }) {
  const { me: mochiMe, meWear } = useMochiColours();
  const t = useT();
  const { c } = useTheme();
  const page = (
    <Screen>
      <KeepAwake />
      <ScrollView contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md }}>
        <Mochi mood="happy" color={mochiMe} wear={meWear} size={100} />
        <AuthTitle size={32}>{t('video.sent.ready')}</AuthTitle>
        <Body muted style={{ textAlign: 'center' }}>{line}</Body>
      </ScrollView>
      {onCancel ? <View style={{ paddingBottom: spacing.md }}><Button title={t('video.pick.cancel')} variant="ghost" onPress={onCancel} /></View> : null}
    </Screen>
  );
  return overlay ? <View accessibilityViewIsModal style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: c.bg }}>{page}</View> : page;
}

/** The chosen video could not be used. A whole page: a small line under the camera went unseen (QA-P2-209). */
export function VideoFailed({ line, onAnother, onClose }: { line: string; onAnother: () => void; onClose: () => void }) {
  const { me: mochiMe, meWear } = useMochiColours();
  const t = useT();
  const { c } = useTheme();
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md }}>
        <Mochi mood="happy" color={mochiMe} wear={meWear} size={100} />
        <AuthTitle size={32}>{t('video.pick.failTitle')}</AuthTitle>
        <Text accessibilityRole="alert" style={{ fontFamily: fonts.medium, fontSize: 16, lineHeight: 24, color: c.textMuted, textAlign: 'center' }}>{line}</Text>
      </ScrollView>
      <View style={{ gap: spacing.md, paddingBottom: spacing.md }}>
        <Button title={t('video.pick.another')} onPress={onAnother} />
        <Button title={t('video.close')} variant="ghost" onPress={onClose} />
      </View>
    </Screen>
  );
}

export function VideoTrim({ picked, note, onReady, onAnother, onClose }: { picked: PickedVideo; /** Why another one could not be chosen. */ note?: string | null; onReady: (clip: { uri: string; ms: number }) => void; onAnother: () => void; onClose: () => void }) {
  const { c } = useTheme();
  const t = useT();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const layout = useVideoLayout();
  const column = layout.kind === 'column';
  const [headerH, setHeaderH] = useState(56);
  const high = useHighQuality();
  const long = needsTrim(picked.ms);
  const [busy, setBusy] = useState(!long);
  const [progress, setProgress] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [startMs, setStartMs] = useState(0);
  const [strip, setStrip] = useState(0);
  const [stills, setStills] = useState<string[]>([]);
  const player = useVideoPlayer(long ? picked.uri : null, (p) => { p.timeUpdateEventInterval = 0.2; });
  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing });
  const { status } = useEvent(player, 'statusChange', { status: player.status });
  const part = clipPart(startMs, picked.ms);
  useRepaintFrame(player, layout.kind);
  const outer = useRef<ComponentRef<typeof ScrollView>>(null);
  useTopWhenLocked(layout.kind !== 'column', outer);
  const alive = useRef(true);
  const run = useRef(0);

  const pause = useCallback(() => { try { player.pause(); } catch { /* released */ } }, [player]);
  const seek = useCallback((ms: number) => { try { player.currentTime = ms / 1000; } catch { /* released */ } }, [player]);
  useEventListener(player, 'timeUpdate', ({ currentTime }) => {
    if (currentTime * 1000 >= part.endMs - 50) { pause(); seek(part.startMs); }
  });
  const toggle = () => {
    if (isPlaying) { pause(); return; }
    const at = player.currentTime * 1000;
    if (at < part.startMs - 100 || at >= part.endMs - ENDED_WITHIN_S * 1000) seek(part.startMs);
    player.play();
  };

  const make = useCallback(async (p: { startMs: number; endMs: number }) => {
    const mine = ++run.current;
    setErr(null);
    if (picked.ms > 0 && picked.ms < VIDEO_MIN_MS) { setBusy(false); setErr(t('video.pick.short')); return; }
    if (freeBytes() < MIN_FREE_BYTES) { setBusy(false); setErr(t('video.record.full')); return; }
    setProgress(0); setBusy(true);
    try {
      const clip = await makeClip(picked, p, high ? VIDEO_HIGH : VIDEO_NORMAL);
      if (!alive.current || mine !== run.current) return;
      forgetPicked(picked);
      onReady({ uri: clip.uri, ms: clampVideoMs(clip.ms) });
    } catch {
      if (alive.current && mine === run.current) { setBusy(false); setErr(t('video.pick.failed')); }
    }
  }, [picked, onReady, t, high]);

  useEffect(() => {
    alive.current = true;
    const off = onClipProgress(setProgress);
    return () => { alive.current = false; off(); void cancelClip(); };
  }, []);
  // A length the phone could not tell (0) is treated as short: the module stops at 60 seconds either way.
  const started = useRef(false);
  useEffect(() => { if (!long && !started.current) { started.current = true; void make({ startMs: 0, endMs: picked.ms > 0 ? Math.min(picked.ms, VIDEO_MAX_MS) : VIDEO_MAX_MS }); } }, [long, make, picked.ms]);
  useEffect(() => {
    if (!long || status !== 'readyToPlay' || stills.length) return;
    let on = true;
    stripStills(player, picked.ms, STILLS).then((s) => { if (on) setStills(s); }, () => {});
    return () => { on = false; };
  }, [long, status, player, picked.ms, stills.length]);

  const close = useCallback(() => { run.current++; void cancelClip(); forgetPicked(picked); onClose(); }, [picked, onClose]);
  const stopMaking = useCallback(() => { if (!long) { close(); return; } run.current++; void cancelClip(); setBusy(false); }, [long, close]);
  const another = () => { pause(); onAnother(); };
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { if (busy) stopMaking(); else close(); return true; });
    return () => sub.remove();
  }, [busy, stopMaking, close]);

  // The strip: drag anywhere on it. The numbers live in a ref, because the responder is made only once.
  const live = useRef({ x0: 0, strip: 0, startMs: 0 });
  live.current.strip = strip; live.current.startMs = part.startMs;
  const move = useRef<(x: number, done: boolean) => void>(() => {});
  move.current = (x, done) => {
    const s = partStart(x, picked.ms, strip);
    setStartMs(s);
    seek(s);
    if (done) AccessibilityInfo.announceForAccessibility(range(s));
  };
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e) => {
      const l = live.current;
      const f = partFrame(l.startMs, picked.ms, l.strip);
      const at = e.nativeEvent.locationX;
      pause();
      // A touch outside the frame brings the frame to the finger.
      l.x0 = at < f.x || at > f.x + f.width ? at - f.width / 2 : f.x;
      move.current(l.x0, false);
    },
    onPanResponderMove: (_e, g) => move.current(live.current.x0 + g.dx, false),
    onPanResponderRelease: (_e, g) => move.current(live.current.x0 + g.dx, true),
  })).current;
  const range = (s: number) => t('video.pick.range', { from: clock(s), to: clock(clipPart(s, picked.ms).endMs) });
  const nudge = (by: number) => { const s = clipPart(part.startMs + by, picked.ms).startMs; pause(); setStartMs(s); seek(s); };

  if (busy) return <VideoWait line={t('video.pick.percent', { percent: Math.round(progress * 100) })} onCancel={stopMaking} />;
  if (!long && err) return <VideoFailed line={err} onAnother={another} onClose={close} />;

  const frame = partFrame(part.startMs, picked.ms, strip);
  const shade = { position: 'absolute', top: 0, bottom: 0, backgroundColor: c.bg, opacity: 0.7 } as const;
  return (
    <Screen wide style={column ? undefined : { padding: 0 }}>
      <View style={[{ flex: 1 }, column ? { width: '100%', maxWidth: CONTENT_MAX, alignSelf: 'center' } : null]}>
      <ScrollView ref={outer} scrollEnabled={column} showsVerticalScrollIndicator={false}
        contentContainerStyle={[{ gap: spacing.md }, column ? { flexGrow: 1, paddingBottom: spacing.md } : { flex: 1, paddingTop: spacing.sm }, layout.kind === 'side' ? { paddingHorizontal: SIDE_PAD, paddingTop: SIDE_PAD, gap: SIDE_PAD } : null]}>
        <View onLayout={(e) => setHeaderH(e.nativeEvent.layout.height)} style={column ? { gap: spacing.md } : { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: layout.kind === 'table' ? spacing.lg : 0 }}>
          <View style={{ flexDirection: 'row' }}><IconButton icon={X} label={t('video.close')} onPress={close} /></View>
          <H1 style={column ? undefined : { marginBottom: 0, flexShrink: 1 }}>{t('video.pick.title')}</H1>
        </View>
        <VideoStage layout={layout} sideStyle={{ paddingTop: spacing.xxl }}
          tableHeight={layout.kind === 'table' ? Math.max(80, layout.top - insets.top - spacing.sm - headerH - spacing.md) : 0} picture={
        <View style={{ ...pictureSize(layout, Math.max(220, Math.min(height * 0.38, 420))), borderRadius: radii.hero, overflow: 'hidden', backgroundColor: '#1D1417', borderWidth: 1.5, borderColor: c.border }}>
          <VideoView allowsVideoFrameAnalysis={false} player={player} style={{ flex: 1 }} contentFit="contain" nativeControls={false} allowsPictureInPicture={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
          <PressableScale onPress={toggle} accessibilityLabel={isPlaying ? t('video.review.pause') : t('video.pick.play')} containerStyle={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: 'rgba(255,255,255,0.92)', alignItems: 'center', justifyContent: 'center', opacity: isPlaying ? 0 : 1 }}><Play size={28} color="#C2456A" fill="#C2456A" /></View>
          </PressableScale>
          <View pointerEvents="none" style={{ position: 'absolute', left: 14, bottom: 14, borderRadius: radii.pill, backgroundColor: 'rgba(29,20,23,0.8)', paddingHorizontal: 12, paddingVertical: 5 }}>
            <Text maxFontSizeMultiplier={1.4} style={{ fontFamily: fonts.bold, fontSize: 14, color: '#FFFFFF' }}>{clock(part.endMs - part.startMs)}</Text>
          </View>
        </View>
        }>
        <View {...pan.panHandlers} accessible accessibilityRole="adjustable" accessibilityLabel={t('video.pick.strip')} accessibilityValue={{ text: range(part.startMs) }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]} onAccessibilityAction={(e) => nudge(e.nativeEvent.actionName === 'increment' ? STEP_MS : -STEP_MS)}
          onLayout={(e) => setStrip(e.nativeEvent.layout.width)} style={{ height: 60, marginTop: spacing.sm }}>
          {/* Nothing inside takes the touch, so its position is always measured on the strip itself. */}
          <View pointerEvents="none" style={{ flex: 1, flexDirection: 'row', borderRadius: 14, overflow: 'hidden', gap: 1, backgroundColor: c.lavenderTint }}>
            {Array.from({ length: STILLS }, (_, i) => <View key={i} style={{ flex: 1, backgroundColor: i % 2 ? '#7D5C70' : '#6D5268' }}>{stills[i] ? <Image source={{ uri: stills[i] }} style={{ width: '100%', height: '100%' }} resizeMode="cover" /> : null}</View>)}
            <View style={{ ...shade, left: 0, width: frame.x }} />
            <View style={{ ...shade, left: frame.x + frame.width, right: 0 }} />
          </View>
          <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: frame.x, width: frame.width, borderRadius: 12, borderWidth: 4, borderColor: c.primary }} />
        </View>
        <View style={{ gap: 6 }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 16, lineHeight: 22, color: c.text, textAlign: 'center' }}>{t('video.pick.best')}</Text>
          <Text style={{ fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, color: c.textMuted, textAlign: 'center' }}>{t('video.pick.original', { time: clock(picked.ms) })}</Text>
          {err ?? note ? <Text accessibilityRole="alert" style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.danger, textAlign: 'center' }}>{err ?? note}</Text> : null}
        </View>
        <View style={{ flex: column ? 1 : 0 }} />
        <Button title={t('video.pick.use')} onPress={() => { pause(); void make(part); }} />
        <Button title={t('video.pick.another')} variant="ghost" onPress={another} />
        </VideoStage>
      </ScrollView>
      </View>
    </Screen>
  );
}
