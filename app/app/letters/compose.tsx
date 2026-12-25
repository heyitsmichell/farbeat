// F6 (Pro): write an open-when letter. Unlock types: date, feeling, reunion.
import { useState } from 'react';
import { ChevronDown, ChevronUp, Lock } from 'lucide-react-native';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { KeyboardAvoid } from '../../src/components/KeyboardAvoid';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth, useMyCouple } from '../../src/lib/AppProvider';
import { createLetter } from '../../src/lib/delightApi';
import { stepDateField, type DateParts } from '../../src/lib/visitLogic';
import { defaultUnlockParts, formatDay, sendLabel, unlockFromParts, validateUnlockParts, UNLOCK_LABELS } from '../../src/lib/delight/letters';
import { useProStatus } from '../../src/lib/pro';
import { PausedBanner } from '../../src/components/ProBits';
import { friendlyError } from '../../src/lib/errors';
import { Body, Button, H1, IconButton, Screen } from '../../src/ui';
import { CloseIcon } from '../../src/components/icons';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii, spacing } from '../../src/theme/tokens';
import { qk } from '../../src/sync/realtime';
import { goBack } from '../../src/lib/goBack';

type UT = 'date' | 'feeling' | 'reunion';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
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

export default function ComposeLetter() {
  const { c } = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [type, setType] = useState<UT>('feeling');
  const [parts, setParts] = useState<DateParts>(() => defaultUnlockParts());
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const proOn = useProStatus().pro;

  if (!proOn) {
    return <Screen><H1>Write a letter</H1><PausedBanner id="compose" /><Body muted>Writing letters is part of Farbeat Pro. Opening letters you receive is always free.</Body><Button title="See Farbeat Pro" onPress={() => router.replace('/paywall')} /></Screen>;
  }
  const unlockAt = type === 'date' ? unlockFromParts(parts) : null;
  const dateErr = type === 'date' ? validateUnlockParts(parts) : null;
  const name = pair?.partner?.display_name ?? 'They';
  const valid = title.trim().length > 0 && body.trim().length > 0 && (type !== 'date' || (unlockAt != null && !dateErr)) && !!pair?.partner;

  const save = async () => {
    if (!pair?.partner || !session) return;
    setBusy(true); setErr(null);
    try {
      await createLetter({ coupleId: pair.couple.id, authorId: session.user.id, recipientId: pair.partner.id, title: title.trim(), body: body.trim(), unlockType: type, unlockAt });
      await qc.invalidateQueries({ queryKey: qk.letters(pair.couple.id) });
      goBack();
    } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  };
  const input = { backgroundColor: c.surfaceAlt, color: c.text, borderRadius: radii.md, padding: spacing.md, fontSize: 16, fontFamily: fonts.medium, marginVertical: spacing.sm };
  return (
    <Screen>
      <KeyboardAvoid behavior="padding" style={{ flex: 1 }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: spacing.xl }}>
        <View style={{ flexDirection: 'row', justifyContent: 'flex-start', marginBottom: spacing.sm }}>
          <IconButton icon={CloseIcon} label="Close" onPress={() => goBack()} />
        </View>
        <H1>Write a letter</H1>
        <TextInput value={title} onChangeText={setTitle} maxLength={80} placeholder="Open when... (title)" placeholderTextColor={c.textMuted} accessibilityLabel="Title" style={input} />
        <TextInput value={body} onChangeText={setBody} multiline placeholder="Dear…" placeholderTextColor={c.textMuted} accessibilityLabel="Letter" style={[input, { minHeight: 160, textAlignVertical: 'top' }]} />
        <Body muted>When can they open it?</Body>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginVertical: spacing.sm }}>
          {(Object.keys(UNLOCK_LABELS) as UT[]).map((t) => (
            <Pressable key={t} onPress={() => setType(t)} accessibilityRole="button" accessibilityLabel={UNLOCK_LABELS[t]} accessibilityState={{ selected: type === t }}
              style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.lg, borderRadius: radii.pill, backgroundColor: type === t ? c.primary : c.surfaceAlt }}>
              <Text style={{ color: type === t ? c.onPrimary : c.text, fontFamily: fonts.semibold }}>{UNLOCK_LABELS[t]}</Text>
            </Pressable>
          ))}
        </View>
        {type === 'date' && (
          <View style={{ gap: spacing.sm, marginBottom: spacing.sm }}>
            <View style={{ flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' }}>
              <Step label="MONTH" value={MONTHS[parts.m - 1]} onStep={(d) => setParts((p) => stepDateField(p, 'm', d))} />
              <Step label="DAY" value={String(parts.d)} onStep={(d) => setParts((p) => stepDateField(p, 'd', d))} />
              <Step label="YEAR" value={String(parts.y)} onStep={(d) => setParts((p) => stepDateField(p, 'y', d))} />
            </View>
            {dateErr ? <Body style={{ color: c.warning }}>{dateErr}</Body> : (
              <>
                <View style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderRadius: radii.pill, backgroundColor: c.glow }}>
                  <Lock size={14} color={c.link} />
                  <Text style={{ fontFamily: fonts.semibold, color: c.link }}>{`Opens on ${formatDay(new Date(parts.y, parts.m - 1, parts.d))}`}</Text>
                </View>
                <Body muted>{`${name} will see this letter in their list, but it stays sealed until that day.`}</Body>
              </>
            )}
          </View>
        )}
        {type === 'reunion' && <Body muted>Opens on your next visit date, or when you both tap "We’re together".</Body>}
        <Button title={sendLabel(type)} onPress={save} disabled={!valid || busy} />
        {err && <Body style={{ color: c.warning }}>{err}</Body>}
      </ScrollView>
      </KeyboardAvoid>
    </Screen>
  );
}
