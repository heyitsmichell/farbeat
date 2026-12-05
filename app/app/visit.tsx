// Deep link farbeat://visit (also the Live Activity url). Shows the countdown and lets either of you set, change or clear the visit.
import { useEffect, useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { KeyboardAvoid } from '../src/components/KeyboardAvoid';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronUp } from 'lucide-react-native';
import { placeFromTz } from '../src/lib/place';
import { useAuth, useMyCouple } from '../src/lib/AppProvider';
import { useMyProfile } from '../src/lib/phase2Hooks';
import { friendlyError } from '../src/lib/errors';
import { saveNextVisit } from '../src/lib/visitApi';
import { DEFAULT_HOUR, TITLE_MAX, VisitParts, buildVisitISO, cleanTitle, datePartsOf, shiftDate, stepDateField, validateVisit } from '../src/lib/visitLogic';
import { Body, Button, Card, H1, Screen } from '../src/ui';
import { BackRow } from '../src/components/PlaceholderScreen';
import { ReunionCountdown } from '../src/components/ReunionCountdown';
import { inVisitWindow } from '../src/widgets/VisitLiveActivity';
import { useRouter } from 'expo-router';
import { useTheme } from '../src/theme/useTheme';
import { fonts, radii, spacing } from '../src/theme/tokens';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number) => String(n).padStart(2, '0');

function Step({ label, value, onStep, wide }: { label: string; value: string; onStep: (d: 1 | -1) => void; wide?: boolean }) {
  const { c } = useTheme();
  const btn = (d: 1 | -1) => (
    <Pressable onPress={() => onStep(d)} accessibilityRole="button" accessibilityLabel={`${d === 1 ? 'Later' : 'Earlier'} ${label.toLowerCase()}`}
      style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c.glow, alignItems: 'center', justifyContent: 'center' }}>
      {d === 1 ? <ChevronUp size={22} color={c.link} /> : <ChevronDown size={22} color={c.link} />}
    </Pressable>
  );
  return (
    <View accessible accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ text: value }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => onStep(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
      style={{ alignItems: 'center', gap: spacing.xs, backgroundColor: c.surfaceAlt, borderRadius: radii.md, paddingVertical: spacing.sm, paddingHorizontal: spacing.md, minWidth: 76, ...(wide ? { alignSelf: 'stretch' } : null) }}>
      <Text style={{ fontFamily: fonts.bold, fontSize: 11, letterSpacing: 1, color: c.textMuted }}>{label}</Text>
      {btn(1)}
      <Text maxFontSizeMultiplier={1.4} style={{ fontFamily: fonts.bold, fontSize: 22, color: c.text }}>{value}</Text>
      {btn(-1)}
    </View>
  );
}

export default function Visit() {
  const { c } = useTheme();
  const { fontScale } = useWindowDimensions();
  const wide = fontScale >= 1.35;
  const rowStyle = { flexDirection: wide ? 'column' : 'row', gap: spacing.sm, justifyContent: 'center', marginVertical: spacing.md } as const;
  const router = useRouter();
  const { session } = useAuth();
  const qc = useQueryClient();
  const { data: pair } = useMyCouple();
  const { data: me } = useMyProfile();
  const [now, setNow] = useState(new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(t); }, []);
  const [editing, setEditing] = useState(false);
  const [parts, setParts] = useState<VisitParts>({ ...datePartsOf(new Date()), hour: DEFAULT_HOUR, minute: 0 });
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const at = pair?.couple.next_visit_at ? new Date(pair.couple.next_visit_at) : null;
  const tz = (z?: string | null) => placeFromTz(z);
  const coupleId = pair?.couple.id;

  const startEdit = () => {
    const base = at && at > new Date() ? at : new Date();
    setParts({ ...datePartsOf(base), hour: at ? base.getHours() : DEFAULT_HOUR, minute: at ? Math.floor(base.getMinutes() / 5) * 5 : 0 });
    setTitle(pair?.couple.reunion_title ?? '');
    setError(null);
    setEditing(true);
  };

  const persist = async (iso: string | null, t: string | null) => {
    if (!coupleId) return false;
    setBusy(true); setError(null);
    try {
      await saveNextVisit(coupleId, iso, t);
      await qc.invalidateQueries({ queryKey: ['my-couple', session?.user.id] });
      return true;
    } catch (e) { setError(friendlyError(e)); return false; } finally { setBusy(false); }
  };

  const save = async () => {
    const bad = validateVisit(parts, new Date());
    if (bad) { setError(bad); return; }
    if (await persist(buildVisitISO(parts), cleanTitle(title))) setEditing(false);
  };

  const clear = () => Alert.alert('Clear the visit?', 'Clear the visit? You can set it again any time.', [
    { text: 'Keep it', style: 'cancel' },
    { text: 'Clear visit', style: 'destructive', onPress: () => { void persist(null, null); } },
  ]);

  const partner = pair?.partner?.display_name;
  const errText = error ? <Text accessibilityLiveRegion="polite" style={{ fontFamily: fonts.medium, fontSize: 14, color: c.text, marginVertical: spacing.sm }}>{error}</Text> : null;
  return (
    <Screen style={{ padding: 0 }}>
      {/* Scrolls so Save and Cancel stay reachable at large text sizes and above the keyboard (RT-iOS-03). */}
      <KeyboardAvoid behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.lg * 3 }}>
      <BackRow />
      <H1>{pair?.couple.reunion_title ?? 'Next visit'}</H1>
      {Platform.OS === 'ios' && !editing && inVisitWindow(now, at) ? (
        <Pressable onPress={() => router.push('/live-activities-off' as never)} accessibilityRole="link" accessibilityLabel="Turn on Live Activities" style={{ minHeight: 44, justifyContent: 'center' }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: c.primary }}>Turn on Live Activities</Text>
        </Pressable>
      ) : null}
      {/* No visit yet: the button below says it, so skip the empty countdown card (it repeated "Pick the day you land"). */}
      {at || editing ? (
      <Card>
        <ReunionCountdown now={now} visit={at} startedAt={pair?.couple.countdown_started_at}
          from={pair?.couple.origin_city ?? tz(me?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone) ?? 'You'}
          to={pair?.couple.destination_city ?? tz(pair?.partner?.timezone)}
          dateLabel={at ? at.toLocaleDateString('en', { month: 'short', day: 'numeric' }) : undefined}
          onPick={coupleId && !editing ? startEdit : undefined} />
      </Card>
      ) : <Body muted style={{ marginBottom: spacing.md }}>{pair?.partner?.display_name ? `Pick the day you and ${pair.partner.display_name} are together again.` : 'Pick the day you’re together again.'}</Body>}
      {editing ? (
        <Card>
          <Body muted>{partner ? `Pick the day you and ${partner} are together again.` : 'Pick the day you’re together again.'}</Body>
          <View style={rowStyle}>
            <Step label="MONTH" wide={wide} value={MONTHS[parts.m - 1]} onStep={(d) => setParts((p) => ({ ...p, ...stepDateField(p, 'm', d) }))} />
            <Step label="DAY" wide={wide} value={String(parts.d)} onStep={(d) => setParts((p) => ({ ...p, ...stepDateField(p, 'd', d) }))} />
            <Step label="YEAR" wide={wide} value={String(parts.y)} onStep={(d) => setParts((p) => ({ ...p, ...stepDateField(p, 'y', d) }))} />
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'center' }}>
            {([['+1 week', { days: 7 }], ['+2 weeks', { days: 14 }], ['+1 month', { months: 1 }]] as const).map(([label, by]) => (
              <Pressable key={label} onPress={() => setParts((p) => ({ ...p, ...shiftDate(p, by) }))} accessibilityRole="button" accessibilityLabel={`Move the date ${label.slice(1)} later`}
                style={{ minHeight: 44, paddingHorizontal: spacing.md, borderRadius: 999, backgroundColor: c.glow, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: c.link }}>{label}</Text>
              </Pressable>
            ))}
          </View>
          <Body muted>Landing time (optional, your local time)</Body>
          <View style={rowStyle}>
            <Step label="HOUR" wide={wide} value={pad(parts.hour)} onStep={(d) => setParts((p) => ({ ...p, hour: (p.hour + d + 24) % 24 }))} />
            <Step label="MINUTE" wide={wide} value={pad(parts.minute)} onStep={(d) => setParts((p) => ({ ...p, minute: (p.minute + d * 5 + 60) % 60 }))} />
          </View>
          <TextInput value={title} onChangeText={(v) => setTitle(v.slice(0, TITLE_MAX))} maxLength={TITLE_MAX}
            placeholder="Name this visit (optional)" placeholderTextColor={c.textMuted} accessibilityLabel="Visit name, optional"
            style={{ fontFamily: fonts.medium, fontSize: 16, color: c.text, backgroundColor: c.surfaceAlt, borderRadius: radii.md, paddingHorizontal: spacing.md, minHeight: 48 }} />
          {errText}
          <Button title={busy ? 'Saving...' : 'Save the date'} onPress={() => { void save(); }} disabled={busy} />
          <Button title="Cancel" variant="ghost" onPress={() => { setEditing(false); setError(null); }} disabled={busy} />
        </Card>
      ) : (
        <View>
          {errText}
          {at ? (
            <>
              <Button title="Change date" onPress={startEdit} disabled={busy || !coupleId} />
              <Button title="Clear visit" variant="ghost" onPress={clear} disabled={busy || !coupleId} />
            </>
          ) : <Button title="Pick the day you land" onPress={startEdit} disabled={!coupleId} />}
        </View>
      )}
      </ScrollView>
      </KeyboardAvoid>
    </Screen>
  );
}
