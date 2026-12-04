// "Our dates": together since (either of us can set it) and my birthday (month and day only).
import { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react-native';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { useMyCouple } from '../src/lib/AppProvider';
import { useOurDates } from '../src/lib/momentsHooks';
import { setMyBirthday, setTogetherSince } from '../src/lib/momentsApi';
import { datePartsOf, stepDateField, type DateParts } from '../src/lib/visitLogic';
import { friendlyError } from '../src/lib/errors';
import { Body, Button, H1, IconButton, Screen } from '../src/ui';
import { CloseIcon } from '../src/components/icons';
import { useTheme } from '../src/theme/useTheme';
import { fonts, radii, spacing } from '../src/theme/tokens';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const BDAY_YEAR = 2000; // a leap year, so Feb 29 stays reachable; the year is never stored
const pad = (n: number) => String(n).padStart(2, '0');

function Step({ label, value, onStep }: { label: string; value: string; onStep: (d: 1 | -1) => void }) {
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
      style={{ alignItems: 'center', gap: spacing.xs, backgroundColor: c.surfaceAlt, borderRadius: radii.md, paddingVertical: spacing.sm, paddingHorizontal: spacing.md, minWidth: 76 }}>
      <Text style={{ fontFamily: fonts.bold, fontSize: 11, letterSpacing: 1, color: c.textMuted }}>{label}</Text>
      {btn(1)}
      <Text maxFontSizeMultiplier={1.4} style={{ fontFamily: fonts.bold, fontSize: 22, color: c.text }}>{value}</Text>
      {btn(-1)}
    </View>
  );
}

export default function OurDates() {
  const { c } = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const { data: pair } = useMyCouple();
  const { data: dates } = useOurDates();
  const name = pair?.partner?.display_name ?? 'they';
  const [since, setSince] = useState<DateParts | null>(null);
  const [birth, setBirth] = useState<DateParts | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!dates) return;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dates.togetherSince ?? '');
    setSince(m ? { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) } : null);
    setBirth(dates.myBirth ? { y: BDAY_YEAR, m: dates.myBirth.month, d: dates.myBirth.day } : null);
  }, [dates]);

  const today = datePartsOf(new Date());
  const sinceInFuture = since != null && (since.y > today.y || (since.y === today.y && (since.m > today.m || (since.m === today.m && since.d > today.d))));
  const save = async () => {
    setBusy(true); setErr(null); setSaved(false);
    try {
      await setTogetherSince(since ? `${since.y}-${pad(since.m)}-${pad(since.d)}` : null);
      await setMyBirthday(birth ? birth.m : null, birth ? birth.d : null);
      await qc.invalidateQueries({ queryKey: ['our-dates'] });
      // R15-16: the Today 'N days of us' pill counts from the together-since date.
      await qc.invalidateQueries({ queryKey: ['together-days'] });
      setSaved(true);
    } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  };
  const label = { fontFamily: fonts.bold, fontSize: 16, color: c.text, marginTop: spacing.md };
  return (
    <Screen style={{ padding: 0 }}>
      {/* Padding lives on the scroll content (like app/visit.tsx) so buttons keep the right-hand gutter (R11C-02). */}
      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.lg * 3 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'flex-start', marginBottom: spacing.sm }}>
          <IconButton icon={CloseIcon} label="Close" onPress={() => router.back()} />
        </View>
        <H1>Our dates</H1>
        <Text accessibilityRole="header" style={label}>Together since</Text>
        <Body muted>{`The day you and ${name} got together. We will mark it every year.`}</Body>
        {since ? (
          <View style={{ gap: spacing.sm, marginVertical: spacing.sm }}>
            <View style={{ flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' }}>
              <Step label="MONTH" value={MONTHS[since.m - 1]} onStep={(d) => setSince((p) => (p ? stepDateField(p, 'm', d) : p))} />
              <Step label="DAY" value={String(since.d)} onStep={(d) => setSince((p) => (p ? stepDateField(p, 'd', d) : p))} />
              <Step label="YEAR" value={String(since.y)} onStep={(d) => setSince((p) => (p ? stepDateField(p, 'y', d) : p))} />
            </View>
            {sinceInFuture ? <Body style={{ color: c.warning }}>That day is still to come. Pick a day that has already happened.</Body> : null}
            <Button title="Clear this date" variant="ghost" onPress={() => setSince(null)} />
          </View>
        ) : <View style={{ marginVertical: spacing.sm }}><Button title="Set the date" variant="ghost" onPress={() => setSince(today)} /></View>}

        <Text accessibilityRole="header" style={label}>My birthday</Text>
        <Body muted>{`Only ${name} sees this. No year needed.`}</Body>
        {birth ? (
          <View style={{ gap: spacing.sm, marginVertical: spacing.sm }}>
            <View style={{ flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' }}>
              <Step label="MONTH" value={MONTHS[birth.m - 1]} onStep={(d) => setBirth((p) => (p ? { ...stepDateField(p, 'm', d), y: BDAY_YEAR } : p))} />
              <Step label="DAY" value={String(birth.d)} onStep={(d) => setBirth((p) => {
                if (!p) return p;
                const n = new Date(BDAY_YEAR, p.m - 1, p.d + d, 12);
                return { y: BDAY_YEAR, m: n.getMonth() + 1, d: n.getDate() };
              })} />
            </View>
            <Button title="Clear my birthday" variant="ghost" onPress={() => setBirth(null)} />
          </View>
        ) : <View style={{ marginVertical: spacing.sm }}><Button title="Add my birthday" variant="ghost" onPress={() => setBirth({ y: BDAY_YEAR, m: 1, d: 1 })} /></View>}

        <View style={{ marginTop: spacing.md }}><Button title="Save" onPress={save} disabled={busy || sinceInFuture} /></View>
        {saved ? <Body muted>Saved.</Body> : null}
        {err ? <Body style={{ color: c.warning }}>{err}</Body> : null}
      </ScrollView>
    </Screen>
  );
}
