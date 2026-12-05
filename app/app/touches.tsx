// Touch language: send a saved pulse pattern (tap), make a new one (tap-and-hold pad), long-press to edit or remove.
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { KeyboardAvoid } from '../src/components/KeyboardAvoid';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useMyCouple } from '../src/lib/AppProvider';
import {
  DEFAULT_HEART, MAX_NAME, MAX_PATTERNS, PATTERN_COLORS, canSavePattern, patternTotalMs, pressesToPattern, validatePattern,
  type PatternColor, type Pulse, type TouchPattern,
} from '../src/lib/moments4b';
import { playTouchPattern, useSendTouch, useTouchPatternActions, useTouchPatterns } from '../src/lib/moments4bHooks';
import { friendlyError } from '../src/lib/errors';
import { useProGate } from '../src/components/ProMomentSheet';
import { BackIcon } from '../src/components/icons';
import { Body, Button, Caption, Card, H1, IconButton, LoadingSkeleton, PressableScale, Screen } from '../src/ui';
import { useTheme } from '../src/theme/useTheme';
import { fonts, radii, spacing } from '../src/theme/tokens';
import { haptics } from '../src/theme/haptics';

type Colors = ReturnType<typeof useTheme>['c'];
/** Palette names -> theme fill + readable ink. `rose` is the primary rose, the rest are the pastels. */
function swatchFor(c: Colors, color: PatternColor): { bg: string; ink: string } {
  return color === 'rose' ? { bg: c.primary, ink: c.onPrimary } : { bg: c[('fill' + color[0].toUpperCase() + color.slice(1)) as 'fillBlush'], ink: c.fillSky !== c.sky ? c.onPrimary : c.text };
}

/** Pulses as little pills: width = how long you pressed, gap = how long you waited. */
function Dots({ pulses, ink }: { pulses: Pulse[]; ink: string }) {
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ flexDirection: 'row', alignItems: 'center', minHeight: 14 }}>
      {pulses.map((p, i) => (
        <View key={i} style={{ width: 8 + (p.on_ms / 1200) * 26, height: 12, borderRadius: 6, backgroundColor: ink, marginRight: 4 + (p.off_ms / 1200) * 14 }} />
      ))}
    </View>
  );
}

const HEART_PATTERN: TouchPattern = { id: '', name: 'Heart', color: 'blush', pattern: DEFAULT_HEART };

export default function Touches() {
  const { c } = useTheme();
  const router = useRouter();
  const { data: pair } = useMyCouple();
  const partner = pair?.partner?.display_name ?? 'your person';
  const list = useTouchPatterns();
  const actions = useTouchPatternActions();
  const send = useSendTouch();
  const gate = useProGate();

  const [sentName, setSentName] = useState<string | null>(null);
  const [menuId, setMenuId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const sentTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (sentTimer.current) clearTimeout(sentTimer.current); }, []);

  // composer
  const [editId, setEditId] = useState<string | undefined>();
  const [presses, setPresses] = useState<{ down: number; up: number }[]>([]);
  const [pulses, setPulses] = useState<Pulse[]>([]);
  const [holding, setHolding] = useState(false);
  const [name, setName] = useState('');
  const [color, setColor] = useState<PatternColor>('blush');
  const downAt = useRef(0);
  const patterns = list.data ?? [];

  const tapSend = async (p: TouchPattern) => {
    setErr(null); setMenuId(null); setConfirmId(null);
    playTouchPattern(p.pattern);
    try {
      await send(p.id || null);
      setSentName(p.name);
      if (sentTimer.current) clearTimeout(sentTimer.current);
      sentTimer.current = setTimeout(() => setSentName(null), 3500);
    } catch (e) { setErr(friendlyError(e)); }
  };

  const onDown = () => { downAt.current = Date.now(); setHolding(true); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}); };
  const onUp = () => {
    setHolding(false);
    if (!downAt.current) return;
    const next = [...presses, { down: downAt.current, up: Date.now() }];
    downAt.current = 0;
    const p = pressesToPattern(next);
    if (p.length < next.length) { haptics.gentleFailure(); setErr('That is all that fits in one touch.'); return; }
    setErr(null); setPresses(next); setPulses(p);
  };
  const reset = () => { setPresses([]); setPulses([]); setEditId(undefined); setName(''); setColor('blush'); setErr(null); };
  const startEdit = (p: TouchPattern) => { setEditId(p.id); setPresses([]); setPulses(p.pattern); setName(p.name); setColor(p.color); setMenuId(null); setErr(null); };
  const save = async () => {
    setErr(null);
    // Two custom touches are free; the default Heart is not counted. Editing an existing one is always fine.
    if (!editId && !gate.check('touch')) return;
    try { await actions.save({ id: editId, name, color, pattern: pulses }); haptics.vibeSent(); reset(); }
    catch (e) { if (!gate.handleError(e)) setErr(friendlyError(e)); }
  };
  const remove = async (id: string) => {
    try { await actions.remove(id); setConfirmId(null); setMenuId(null); if (editId === id) reset(); } catch (e) { setErr(friendlyError(e)); }
  };

  const patErr = pulses.length ? validatePattern(pulses) : null;
  const ready = canSavePattern(name, color, pulses);
  const atLimit = !editId && patterns.length >= MAX_PATTERNS;
  const menuPattern = patterns.find((p) => p.id === menuId);
  const field = { minHeight: 48, borderRadius: radii.input, borderWidth: 1.5, borderColor: c.border, backgroundColor: c.surface, color: c.text, fontFamily: fonts.medium, fontSize: 16, paddingHorizontal: 14 } as const;

  return (
    <Screen style={{ padding: 0 }}>
      <KeyboardAvoid behavior="padding" style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxl }} keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.sm }}>
          <IconButton icon={BackIcon} label="Back" role="link" onPress={() => router.back()} />
          <H1 style={{ marginBottom: 0 }}>Touches</H1>
        </View>
        <Body muted>{`Tap one and ${partner} feels it in their hand. Hold a touch down to change it.`}</Body>
        {gate.known && gate.status && !gate.status.pro ? <Caption style={{ marginTop: spacing.xs }}>{`Heart is built in · ${Math.min(gate.status.free.custom_touches_used, gate.status.free.custom_touches_limit)} of ${gate.status.free.custom_touches_limit} custom touches`}</Caption> : null}

        <View accessibilityLiveRegion="polite" style={{ minHeight: 28, justifyContent: 'center', marginTop: spacing.sm }}>
          {sentName ? <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: c.success }}>{`Sent “${sentName}” to ${partner}`}</Text> : null}
        </View>

        {list.isLoading ? <LoadingSkeleton rows={2} /> : (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            {[HEART_PATTERN, ...patterns].map((p, i) => {
              const s = swatchFor(c, p.color);
              const builtIn = !p.id;
              return (
                <Pressable key={p.id || 'heart'} onPress={() => void tapSend(p)} onLongPress={builtIn ? undefined : () => { haptics.select(); setMenuId(p.id); setConfirmId(null); }}
                  accessibilityRole="button" accessibilityLabel={`${p.name}. Send to ${partner}`} accessibilityHint={builtIn ? undefined : 'Hold to edit or remove'}
                  style={({ pressed }) => ({ minHeight: 56, minWidth: 96, borderRadius: radii.sticker, backgroundColor: s.bg, borderWidth: 3, borderColor: c.edgeSoft, paddingHorizontal: 14, paddingVertical: 8, justifyContent: 'center', gap: 6, opacity: pressed ? 0.75 : 1, transform: [{ rotate: `${(i % 3 - 1) * 0.8}deg` }] })}>
                  <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: s.ink }}>{p.name}</Text>
                  <Dots pulses={p.pattern} ink={s.ink} />
                </Pressable>
              );
            })}
          </View>
        )}

        {menuPattern ? (
          <Card quiet style={{ marginTop: spacing.md, marginBottom: 0 }}>
            {confirmId === menuPattern.id ? (
              <>
                <Body>{`Remove “${menuPattern.name}” for both of you? Touches already sent stay as they were.`}</Body>
                <Button title="Remove it" onPress={() => void remove(menuPattern.id)} disabled={actions.busy} />
                <Button title="Keep it" variant="ghost" onPress={() => setConfirmId(null)} />
              </>
            ) : (
              <>
                <Body>{`“${menuPattern.name}”`}</Body>
                <Button title="Edit" variant="ghost" onPress={() => startEdit(menuPattern)} />
                <Button title="Remove" variant="ghost" onPress={() => setConfirmId(menuPattern.id)} />
                <Button title="Never mind" variant="ghost" onPress={() => setMenuId(null)} />
              </>
            )}
          </Card>
        ) : null}

        <Card style={{ marginTop: spacing.xl }}>
          <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 22, color: c.text, marginBottom: spacing.xs }}>{editId ? 'Change this touch' : 'Make a touch'}</Text>
          {atLimit ? <Body muted>{`You have ${MAX_PATTERNS} touches already. Remove one to make another.`}</Body> : (
            <>
              <Caption>Press and hold for a long pulse, tap for a short one. Up to 12 pulses.</Caption>
              <Pressable onPressIn={onDown} onPressOut={onUp} accessibilityRole="button" accessibilityLabel="Tap and hold to record your touch" accessibilityHint="Each press becomes one pulse"
                style={{ marginVertical: spacing.md, minHeight: 132, borderRadius: radii.card, borderWidth: 2, borderStyle: 'dashed', borderColor: holding ? c.primary : c.border, backgroundColor: holding ? c.glow : c.surfaceAlt, alignItems: 'center', justifyContent: 'center', gap: spacing.sm }}>
                <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.textMuted }}>{holding ? 'Holding…' : pulses.length ? 'Keep going, or stop here' : 'Press here'}</Text>
                <Dots pulses={pulses} ink={c.primary} />
              </Pressable>
              <Caption>{pulses.length ? `${pulses.length} ${pulses.length === 1 ? 'pulse' : 'pulses'}, ${(patternTotalMs(pulses) / 1000).toFixed(1)} s` : 'Nothing recorded yet'}</Caption>
              {patErr ? <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: c.warning }}>{patErr}</Text> : null}
              <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm }}>
                <View style={{ flex: 1 }}><Button title="Feel it" variant="ghost" onPress={() => playTouchPattern(pulses)} disabled={!pulses.length} /></View>
                <View style={{ flex: 1 }}><Button title="Start over" variant="ghost" onPress={() => { setPresses([]); setPulses([]); setErr(null); }} disabled={!pulses.length} /></View>
              </View>

              <TextInput value={name} onChangeText={setName} maxLength={MAX_NAME} placeholder="What do you call it?" placeholderTextColor={c.textMuted} accessibilityLabel="Touch name" style={[field, { marginTop: spacing.md }]} />
              <Caption style={{ textAlign: 'right', marginTop: 2 }}>{`${name.length}/${MAX_NAME}`}</Caption>
              <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs, flexWrap: 'wrap' }}>
                {PATTERN_COLORS.map((k) => {
                  const s = swatchFor(c, k);
                  return (
                    <PressableScale key={k} onPress={() => { haptics.select(); setColor(k); }} accessibilityLabel={`${k} color`} accessibilityRole="radio" accessibilityState={{ selected: color === k }}
                      style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: s.bg, borderWidth: color === k ? 3 : 2, borderColor: color === k ? c.text : c.edgeSoft, alignItems: 'center', justifyContent: 'center' }}>
                      {color === k ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: s.ink }} /> : null}
                    </PressableScale>
                  );
                })}
              </View>
              <View style={{ marginTop: spacing.md }}>
                <Button title={editId ? 'Save changes' : 'Save touch'} onPress={() => void save()} disabled={!ready || actions.busy} />
                {editId ? <Button title="Cancel" variant="ghost" onPress={reset} /> : null}
              </View>
            </>
          )}
        </Card>
        {err ? <Text accessibilityLiveRegion="polite" style={{ fontFamily: fonts.medium, fontSize: 14, color: c.warning, marginTop: spacing.sm }}>{err}</Text> : null}
      </ScrollView>
      </KeyboardAvoid>
      {gate.sheet}
    </Screen>
  );
}
