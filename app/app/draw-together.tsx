// Draw together (Phase 1, Pro): one canvas, both phones, live. Opening the room (start_live_draw) invites the partner;
// strokes travel on the private `draw:{couple}` topic. Each person can only undo, erase or clear their own lines.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Text, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useAuth, useMyCouple } from '../src/lib/AppProvider';
import { useLiveMoment } from '../src/lib/pro';
import { startLiveDraw } from '../src/lib/phase1';
import { useSendDoodle } from '../src/lib/togetherHooks';
import { newId } from '../src/lib/data';
import { applyDraw, EMPTY_ROOM, MAX_STROKES_EACH, mine, paintable, partnerPen, toDoodleStrokes, type DrawMsg, type RoomState } from '../src/lib/drawLive';
import { buildDoodleSvg, decimate, DOODLE_COLORS, DOODLE_HEX, DOODLE_LABEL, DOODLE_WIDTHS, normalizePoint, strokesHit, validateDoodle, type DoodleColor, type Pt } from '../src/lib/stepD';
import { joinDrawRoom, type DrawRoom } from '../src/sync/drawRoom';
import { friendlyError } from '../src/lib/errors';
import { proRequiredFeature } from '../src/lib/proLogic';
import { useProGate } from '../src/components/ProMomentSheet';
import { DoodleView } from '../src/components/DoodleView';
import { BackRow } from '../src/components/PlaceholderScreen';
import { Body, Button, H1, PressableScale, Screen } from '../src/ui';
import { haptics } from '../src/theme/haptics';
import { useTheme } from '../src/theme/useTheme';
import { fonts, radii, spacing } from '../src/theme/tokens';

type Phase = 'opening' | 'locked' | 'open' | 'failed';
const FLUSH_MS = 100; // ~10 messages a second per person keeps us well inside Realtime quotas

export default function DrawTogether() {
  const { c } = useTheme();
  const router = useRouter();
  const { session } = useAuth();
  const me = session?.user.id ?? '';
  const { data: pair } = useMyCouple();
  const coupleId = pair?.couple.id;
  const name = pair?.partner?.display_name ?? 'your person';
  const pro = useProGate();
  const sendDoodle = useSendDoodle();
  const { width, height } = useWindowDimensions();
  // The canvas takes the height left after the copy, tools and buttons (Screen does not scroll), measured on layout.
  const [room_h, setRoomH] = useState(0);
  const size = Math.max(160, Math.min(width - spacing.lg * 2 - 12, room_h ? room_h - 12 : height - 520, 420));

  const [phase, setPhase] = useState<Phase>('opening');
  const [room, setRoom] = useState<RoomState>(EMPTY_ROOM);
  const [here, setHere] = useState(false);
  const [color, setColor] = useState<DoodleColor>('rose');
  const [penW, setPenW] = useState<number>(DOODLE_WIDTHS[1]);
  const [eraser, setEraser] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  // Finished strokes never change (erase removes them), so their ids identify the picture; one send per picture.
  const [sentKey, setSentKey] = useState<string | null>(null);
  const drawingKey = room.strokes.map((s) => s.id).join(',');
  const alreadySent = sentKey === drawingKey;
  const [err, setErr] = useState<string | null>(null);
  const roomRef = useRef<RoomState>(EMPTY_ROOM);
  const chan = useRef<DrawRoom | null>(null);
  const stroke = useRef<{ id: string; pts: Pt[]; sent: number } | null>(null);
  useLiveMoment(phase === 'open' && here); // never a paywall mid-drawing

  const apply = useCallback((m: DrawMsg) => { roomRef.current = applyDraw(roomRef.current, m); setRoom(roomRef.current); }, []);
  const send = useCallback((m: DrawMsg) => { apply(m); chan.current?.send(m); }, [apply]);

  // Open (or join) the room, then the channel. The topic only admits us once the room exists.
  const open = useCallback(async (notify: boolean) => {
    if (!coupleId || !me) return;
    setErr(null);
    try {
      await startLiveDraw(notify);
      if (!chan.current) {
        chan.current = joinDrawRoom(coupleId, me, {
          msg: (m) => {
            if (m.t === 'hello') { chan.current?.send({ t: 'state', by: me, strokes: mine(roomRef.current, me) }); return; }
            apply(m);
          },
          partnerHere: (h) => { setHere((was) => { if (h && !was) haptics.heartReceive(); return h; }); },
          joined: () => chan.current?.send({ t: 'hello', by: me }),
          failed: () => { chan.current?.leave(); chan.current = null; setPhase('failed'); },
        });
      }
      setPhase('open');
    } catch (e) {
      if (proRequiredFeature(e)) { setPhase('locked'); return; }
      setErr(friendlyError(e)); setPhase('failed');
    }
  }, [coupleId, me, apply]);

  useEffect(() => { void open(true); return () => { chan.current?.leave(); chan.current = null; }; }, [open]);

  // While drawing, stream new points every FLUSH_MS so the partner sees the line grow.
  const flush = useCallback(() => {
    const s = stroke.current;
    if (!s || s.sent >= s.pts.length) return;
    send({ t: 'pts', id: s.id, by: me, color, width: penW, pts: s.pts.slice(s.sent) });
    s.sent = s.pts.length;
  }, [send, me, color, penW]);
  useEffect(() => { const t = setInterval(flush, FLUSH_MS); return () => clearInterval(t); }, [flush]);

  const pt = useCallback((x: number, y: number) => normalizePoint(x, y, size, size), [size]);
  const erase = useCallback((x: number, y: number) => {
    const [nx, ny] = pt(x, y);
    const own = mine(roomRef.current, me);
    const hit = strokesHit(own, nx, ny).map((i) => own[i].id);
    if (hit.length) { send({ t: 'erase', by: me, ids: hit }); haptics.select(); }
  }, [pt, me, send]);
  const begin = useCallback((x: number, y: number) => {
    if (eraser) { erase(x, y); return; }
    if (mine(roomRef.current, me).length >= MAX_STROKES_EACH) { setNote('Your side is full. Undo or clear to keep drawing.'); return; }
    stroke.current = { id: newId(), pts: [pt(x, y)], sent: 0 };
  }, [eraser, erase, me, pt]);
  const move = useCallback((x: number, y: number) => {
    if (eraser) { erase(x, y); return; }
    const s = stroke.current; if (!s) return;
    s.pts.push(pt(x, y));
    if (s.pts.length > 2000) { s.pts = decimate(s.pts, 1000); s.sent = s.pts.length; } // the final 'end' carries the full line
  }, [eraser, erase, pt]);
  const end = useCallback(() => {
    const s = stroke.current; stroke.current = null;
    if (!s || eraser) return;
    send({ t: 'end', id: s.id, by: me, color, width: penW, pts: decimate(s.pts) });
  }, [eraser, send, me, color, penW]);
  const pan = useMemo(() => Gesture.Pan().runOnJS(true).minDistance(0)
    .onBegin((e) => begin(e.x, e.y)).onUpdate((e) => move(e.x, e.y)).onFinalize(() => end()), [begin, move, end]);

  const undo = () => { const own = mine(roomRef.current, me); const last = own[own.length - 1]; if (last) send({ t: 'erase', by: me, ids: [last.id] }); };
  const clearMine = () => send({ t: 'clear', by: me });

  const putOnWidget = async () => {
    setErr(null); setBusy(true);
    try {
      const key = roomRef.current.strokes.map((s) => s.id).join(',');
      const svg = buildDoodleSvg(toDoodleStrokes(roomRef.current));
      const bad = validateDoodle(svg);
      if (bad) throw new Error(bad === 'EMPTY' ? 'Draw something first.' : 'That one got too detailed. Undo a few lines first.');
      await sendDoodle({ kind: 'svg', svg, caption: null });
      haptics.vibeSent(); setSentKey(key); setNote(`Sent. It is on ${name}’s widget now.`);
    } catch (e) { haptics.gentleFailure(); setErr(e instanceof Error && !/^[A-Z_]+$/.test(e.message) ? e.message : friendlyError(e)); }
    setBusy(false);
  };

  if (phase === 'locked') {
    return (
      <Screen>
        <BackRow />
        <H1>Draw together</H1>
        <Body muted>{`Drawing on one page with ${name}, live, is part of Farbeat Pro. Your first one was free. One subscription covers you both.`}</Body>
        <View style={{ marginTop: spacing.md }}><Button title="See Farbeat Pro" onPress={() => pro.show('draw_live')} /></View>
        <Button title={`Draw for ${name} instead`} variant="ghost" onPress={() => router.replace('/doodle')} />
        {pro.sheet}
      </Screen>
    );
  }

  const pen = partnerPen(room, me);
  const strokes = paintable(room);
  return (
    <Screen>
      <BackRow />
      <H1>Draw together</H1>
      <View accessible accessibilityLiveRegion="polite" accessibilityLabel={here ? `${name} is drawing with you` : `Waiting for ${name}`}
        style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: here ? c.mintTint : c.surfaceAlt, borderRadius: 999, paddingHorizontal: 12, minHeight: 32 }}>
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: here ? c.onMint : c.textMuted }} />
        <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: here ? c.onMint : c.textMuted }}>{phase === 'opening' ? 'Opening the page…' : here ? `${name} is drawing with you` : `Waiting for ${name}`}</Text>
      </View>
      {!here && phase === 'open' ? <Body muted style={{ marginTop: spacing.xs }}>{`${name} gets a quiet nudge, unless they’re asleep. Start drawing, they join you on the same page.`}</Body> : null}
      {phase === 'failed' ? <Body muted style={{ marginTop: spacing.xs }}>Couldn’t open the page. Check your connection and try again.</Body> : null}

      <View style={{ flex: 1, minHeight: 172, marginTop: spacing.md, alignItems: 'center', justifyContent: 'center' }} onLayout={(e) => setRoomH(Math.floor(e.nativeEvent.layout.height))}>
      <View style={{ padding: 3, borderRadius: radii.card, backgroundColor: '#FFFFFF', borderWidth: 3, borderColor: c.border }}>
        <GestureDetector gesture={pan}>
          <View accessible accessibilityLabel={`Shared drawing canvas. ${room.strokes.length} lines`} accessibilityHint="Draw with your finger"
            style={{ width: size, height: size, borderRadius: radii.sm, overflow: 'hidden', backgroundColor: '#FFFDF9' }}>
            <DoodleView strokes={strokes} size={size} />
            {pen ? (
              <View pointerEvents="none" style={{ position: 'absolute', left: pen[0] * size - 7, top: pen[1] * size - 7, flexDirection: 'row', alignItems: 'center' }}>
                <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: c.primary, borderWidth: 3, borderColor: '#FFFFFF' }} />
                <View style={{ marginLeft: 4, backgroundColor: c.primary, borderRadius: 12, paddingHorizontal: 8, paddingVertical: 2 }}>
                  <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: c.onPrimary }}>{name}</Text>
                </View>
              </View>
            ) : null}
          </View>
        </GestureDetector>
      </View>
      </View>

      <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md, flexWrap: 'wrap' }} accessibilityRole="radiogroup">
        {DOODLE_COLORS.map((k) => (
          <PressableScale key={k} onPress={() => { haptics.select(); setColor(k); setEraser(false); }} accessibilityLabel={DOODLE_LABEL[k]} accessibilityRole="radio" accessibilityState={{ selected: color === k && !eraser }}
            style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: DOODLE_HEX[k], borderWidth: 4, borderColor: color === k && !eraser ? '#FFFFFF' : c.bg, ...(color === k && !eraser ? { boxShadow: `0 0 0 2px ${DOODLE_HEX[k]}` } : null) }}>
            <View />
          </PressableScale>
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm, flexWrap: 'wrap' }}>
        {chip('Pen', !eraser, () => setEraser(false))}
        {chip('Eraser', eraser, () => setEraser(true))}
        {chip('Undo mine', false, undo)}
        {chip('Clear mine', false, clearMine)}
        {DOODLE_WIDTHS.map((w) => chip(w === 4 ? 'Thin' : w === 8 ? 'Medium' : 'Thick', penW === w && !eraser, () => { setPenW(w); setEraser(false); }))}
      </View>
      <Body muted style={{ marginTop: spacing.xs }}>Undo and the eraser only touch your own lines.</Body>
      {note && alreadySent ? <Text accessibilityLiveRegion="polite" style={{ marginTop: spacing.xs, fontFamily: fonts.semibold, fontSize: 14, color: c.text }}>{note}</Text> : null}
      {err ? <Text accessibilityRole="alert" style={{ marginTop: spacing.xs, fontFamily: fonts.semibold, fontSize: 14, color: c.warning }}>{err}</Text> : null}

      {/* Stacked: side by side, the widget label wraps on narrow phones. */}
      <View style={{ gap: spacing.sm, marginTop: spacing.md, marginBottom: spacing.xl }}>
        <View><Button title={busy ? 'Sending…' : alreadySent ? `On ${name}’s widget` : `Put it on ${name}’s widget`} onPress={() => void putOnWidget()} disabled={busy || alreadySent || room.strokes.length === 0} /></View>
        {!here || phase === 'failed'
          ? <Button title={phase === 'failed' ? 'Try again' : `Nudge ${name}`} variant="ghost" onPress={() => void open(true)} />
          : null}
      </View>
      {pro.sheet}
    </Screen>
  );

  function chip(label: string, on: boolean, onPress: () => void) {
    return (
      <PressableScale key={label} onPress={() => { haptics.select(); onPress(); }} accessibilityLabel={label} accessibilityRole="button" accessibilityState={{ selected: on }}
        style={{ minHeight: 44, paddingHorizontal: 14, borderRadius: radii.chip, justifyContent: 'center', backgroundColor: on ? c.glow : c.surface, borderWidth: 2, borderColor: on ? c.primary : c.border }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: on ? c.link : c.text }}>{label}</Text>
      </PressableScale>
    );
  }
}
