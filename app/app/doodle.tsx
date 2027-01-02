// Doodle composer: finger-draw on a square canvas; strokes are normalized 0..1 and sent as JSON (or a photo is sent instead).
import { useCallback, useMemo, useRef, useState } from 'react';
import { Image, ScrollView, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import * as ImagePicker from 'expo-image-picker';
import { useAuth, useMyCouple } from '../src/lib/AppProvider';
import { useSendDoodle } from '../src/lib/togetherHooks';
import {
  buildDoodleSvg, CAPTION_MAX, DOODLE_COLORS, DOODLE_HEX, DOODLE_LABEL, DOODLE_WIDTHS, finishStroke, MAX_STROKES, normalizePoint, strokesHit, validateDoodle,
  type DoodleColor, type Pt, type Stroke,
} from '../src/lib/stepD';
import { uploadDoodlePhoto } from '../src/lib/storageUpload';
import { friendlyError } from '../src/lib/errors';
import { useProGate } from '../src/components/ProMomentSheet';
import { DoodleView } from '../src/components/DoodleView';
import { KeyboardAvoid, scrollToEndWhenKeyboardUp } from '../src/components/KeyboardAvoid';
import { BackRow } from '../src/components/PlaceholderScreen';
import { Body, Button, H1, PressableScale, Screen } from '../src/ui';
import { haptics } from '../src/theme/haptics';
import { useTheme } from '../src/theme/useTheme';
import { fonts, radii, spacing } from '../src/theme/tokens';
import { goBack } from '../src/lib/goBack';

type Tool = 'pen' | 'eraser';

export default function Doodle() {
  const { c } = useTheme();
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const send = useSendDoodle();
  const pro = useProGate();
  const { width, height } = useWindowDimensions();
  // R15-14: on wide windows (open foldables, tablets) the canvas sits beside the controls, so it can use the height.
  const twoCol = width >= 840;
  const size = twoCol
    ? Math.max(200, Math.min(width / 2 - spacing.lg * 2 - 14, height - 240, 560))
    : Math.max(200, Math.min(width - spacing.lg * 2 - 14, height - 560, 380));
  const name = pair?.partner?.display_name ?? 'your person';

  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [live, setLive] = useState<Pt[]>([]);
  const [tool, setTool] = useState<Tool>('pen');
  const [color, setColor] = useState<DoodleColor>('rose');
  const [width8, setWidth] = useState<number>(DOODLE_WIDTHS[1]);
  const [caption, setCaption] = useState('');
  const [drawing, setDrawing] = useState(false);
  const scroller = useRef<React.ElementRef<typeof ScrollView>>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const liveRef = useRef<Pt[]>([]);
  const strokesRef = useRef<Stroke[]>([]);
  strokesRef.current = strokes;

  const pt = useCallback((x: number, y: number) => normalizePoint(x, y, size, size), [size]);
  const erase = useCallback((x: number, y: number) => {
    const [nx, ny] = pt(x, y);
    const hit = strokesHit(strokesRef.current, nx, ny);
    if (hit.length) { setStrokes((s) => s.filter((_, i) => !hit.includes(i))); haptics.select(); }
  }, [pt]);
  const begin = useCallback((x: number, y: number) => {
    if (tool === 'eraser') { erase(x, y); return; }
    liveRef.current = [pt(x, y)]; setLive(liveRef.current);
  }, [tool, erase, pt]);
  const move = useCallback((x: number, y: number) => {
    if (tool === 'eraser') { erase(x, y); return; }
    liveRef.current = [...liveRef.current, pt(x, y)];
    if (liveRef.current.length > 4000) liveRef.current = liveRef.current.slice(-4000);
    setLive(liveRef.current);
  }, [tool, erase, pt]);
  const end = useCallback(() => {
    if (tool === 'pen' && liveRef.current.length) {
      const s = finishStroke(color, width8, liveRef.current);
      if (s) setStrokes((all) => (all.length >= MAX_STROKES ? all : [...all, s]));
    }
    liveRef.current = []; setLive([]);
  }, [tool, color, width8]);

  const pan = useMemo(() => Gesture.Pan().runOnJS(true).minDistance(0)
    .onBegin((e) => { setDrawing(true); begin(e.x, e.y); }).onUpdate((e) => move(e.x, e.y)).onFinalize(() => { setDrawing(false); end(); }), [begin, move, end]);

  const shown = live.length ? [...strokes, { color, width: width8, points: live } as Stroke] : strokes;
  const full = strokes.length >= MAX_STROKES;

  const pickPhoto = async () => {
    setErr(null);
    try {
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.5 });
      if (!r.canceled && r.assets[0]) setPhoto(r.assets[0].uri);
    } catch (e) { setErr(friendlyError(e)); }
  };

  const submit = async () => {
    setErr(null); setBusy(true);
    const cap = caption.trim().slice(0, CAPTION_MAX) || null;
    try {
      if (photo) {
        const userId = session?.user.id; const coupleId = pair?.couple.id;
        if (!userId || !coupleId) throw new Error('NOT_PAIRED');
        const path = await uploadDoodlePhoto(coupleId, userId, photo);
        await send({ kind: 'photo', path, caption: cap });
      } else {
        const svg = buildDoodleSvg(strokes);
        const bad = validateDoodle(svg);
        if (bad) throw new Error(bad === 'EMPTY' ? 'Draw something first.' : 'That one got too detailed. Clear it and try fewer strokes.');
        await send({ kind: 'svg', svg, caption: cap });
      }
      haptics.vibeSent();
      goBack();
    } catch (e) { haptics.gentleFailure(); setErr(e instanceof Error && !/^[A-Z_]+$/.test(e.message) ? e.message : friendlyError(e)); }
    setBusy(false);
  };

  const chip = (label: string, on: boolean, onPress: () => void) => (
    <PressableScale key={label} onPress={() => { haptics.select(); onPress(); }} accessibilityLabel={label} accessibilityRole="radio" accessibilityState={{ selected: on }}
      style={{ minHeight: 44, paddingHorizontal: 16, borderRadius: radii.chip, justifyContent: 'center', backgroundColor: on ? c.glow : c.surface, borderWidth: 2, borderColor: on ? c.primary : c.border }}>
      <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: on ? c.link : c.text }}>{label}</Text>
    </PressableScale>
  );

  return (
    <Screen wide={twoCol}>
      <BackRow />
      <KeyboardAvoid behavior="padding" style={{ flex: 1 }}>
        {/* Scrolling is off while a stroke is being drawn, so the page never moves under the finger (QA-P2-307). */}
        <ScrollView ref={scroller} scrollEnabled={!drawing} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} style={{ marginHorizontal: -spacing.lg }} contentContainerStyle={{ flexGrow: 1, paddingHorizontal: spacing.lg }}>
          <H1>{`Draw on ${name}’s Home Screen`}</H1>
          <Body muted style={{ marginTop: 2 }}>{`${name} sees it in the app, just like this.`}</Body>
          {!pro.pro ? (
            <PressableScale onPress={() => pro.show('doodle_widget')} accessibilityRole="button" accessibilityLabel="On their Home Screen with Farbeat Pro. Learn more" style={{ minHeight: 44, justifyContent: 'center' }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: c.link }}>On their Home Screen with Farbeat Pro</Text>
            </PressableScale>
          ) : <Body muted>{`Shows exactly like this on ${name}’s widget`}</Body>}

          <View style={twoCol ? { flexDirection: 'row', gap: spacing.xl, alignItems: 'flex-start' } : undefined}>
          <View style={{ alignSelf: twoCol ? 'flex-start' : 'center', marginTop: spacing.md, padding: 4, borderRadius: radii.card, backgroundColor: '#FFFFFF', borderWidth: 3, borderColor: c.border }}>
            {photo ? (
              <Image source={{ uri: photo }} style={{ width: size, height: size, borderRadius: radii.sm }} accessibilityLabel="Your photo" />
            ) : (
              <GestureDetector gesture={pan}>
                <View accessible accessibilityLabel="Drawing canvas" accessibilityHint="Draw with your finger" style={{ width: size, height: size, borderRadius: radii.sm, overflow: 'hidden', backgroundColor: '#FFFDF9' }}>
                  <DoodleView strokes={shown} size={size} />
                </View>
              </GestureDetector>
            )}
          </View>

          <View style={twoCol ? { flex: 1, maxWidth: 480 } : undefined}>
          {photo ? (
            <View style={{ marginTop: spacing.md }}><Button title="Draw instead" variant="ghost" onPress={() => setPhoto(null)} /></View>
          ) : (
            <>
              <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md, flexWrap: 'wrap' }}>
                {chip('Pen', tool === 'pen', () => setTool('pen'))}
                {chip('Eraser', tool === 'eraser', () => setTool('eraser'))}
                {chip('Undo', false, () => setStrokes((s) => s.slice(0, -1)))}
                {chip('Clear', false, () => setStrokes([]))}
              </View>
              <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md, flexWrap: 'wrap' }} accessibilityRole="radiogroup">
                {DOODLE_COLORS.map((k) => (
                  <PressableScale key={k} onPress={() => { haptics.select(); setColor(k); setTool('pen'); }} accessibilityLabel={DOODLE_LABEL[k]} accessibilityRole="radio" accessibilityState={{ selected: color === k }}
                    style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: DOODLE_HEX[k], borderWidth: 4, borderColor: color === k ? '#FFFFFF' : c.bg, ...(color === k ? { boxShadow: `0 0 0 2px ${DOODLE_HEX[k]}` } : null) }}>
                    <View />
                  </PressableScale>
                ))}
              </View>
              <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md, alignItems: 'center' }} accessibilityRole="radiogroup">
                {DOODLE_WIDTHS.map((w) => (
                  <PressableScale key={w} onPress={() => { haptics.select(); setWidth(w); }} accessibilityLabel={`Brush ${w === 4 ? 'thin' : w === 8 ? 'medium' : 'thick'}`} accessibilityRole="radio" accessibilityState={{ selected: width8 === w }}
                    style={{ width: 56, height: 44, borderRadius: radii.chip, alignItems: 'center', justifyContent: 'center', backgroundColor: width8 === w ? c.glow : c.surface, borderWidth: 2, borderColor: width8 === w ? c.primary : c.border }}>
                    <View style={{ width: 30, height: w, borderRadius: w / 2, backgroundColor: c.text }} />
                  </PressableScale>
                ))}
                {full ? <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: c.textMuted }}>Canvas is full. Undo to keep drawing.</Text> : null}
              </View>
            </>
          )}

          <TextInput value={caption} onChangeText={(t) => setCaption(t.slice(0, CAPTION_MAX))} placeholder="Add a few words (optional)" placeholderTextColor={c.textMuted} maxLength={CAPTION_MAX} accessibilityLabel="Caption"
            onFocus={scrollToEndWhenKeyboardUp(scroller)}
            style={{ marginTop: spacing.md, minHeight: 48, borderRadius: radii.input, borderWidth: 1.5, borderColor: c.border, backgroundColor: c.surface, color: c.text, fontFamily: fonts.medium, fontSize: 16, paddingHorizontal: 14 }} />
          {err ? <Text accessibilityRole="alert" style={{ marginTop: spacing.sm, fontFamily: fonts.semibold, fontSize: 14, color: c.warning }}>{err}</Text> : null}

          <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md, marginBottom: spacing.xl }}>
            {!photo ? <View style={{ flex: 1 }}><Button title="Add a photo" variant="ghost" onPress={() => void pickPhoto()} disabled={busy} /></View> : null}
            <View style={{ flex: 1.4 }}><Button title={busy ? 'Sending…' : `Send to ${name}`} onPress={() => void submit()} disabled={busy || (!photo && strokes.length === 0)} /></View>
          </View>
          </View>
          </View>
        </ScrollView>
      </KeyboardAvoid>
      {pro.sheet}
    </Screen>
  );
}
