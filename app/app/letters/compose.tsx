// F6 (Pro): write an open-when letter. Unlock types: date, feeling, reunion.
import { useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth, useMyCouple } from '../../src/lib/AppProvider';
import { createLetter } from '../../src/lib/delightApi';
import { parseUnlockDate, UNLOCK_LABELS } from '../../src/lib/delight/letters';
import { useProStatus } from '../../src/lib/pro';
import { PausedBanner } from '../../src/components/ProBits';
import { friendlyError } from '../../src/lib/errors';
import { Body, Button, H1, IconButton, Screen } from '../../src/ui';
import { CloseIcon } from '../../src/components/icons';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii, spacing } from '../../src/theme/tokens';
import { qk } from '../../src/sync/realtime';

type UT = 'date' | 'feeling' | 'reunion';

export default function ComposeLetter() {
  const { c } = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [type, setType] = useState<UT>('feeling');
  const [dateText, setDateText] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const proOn = useProStatus().pro;

  if (!proOn) {
    return <Screen><H1>Write a letter</H1><PausedBanner id="compose" /><Body muted>Writing letters is part of Farbeat Pro. Opening letters you receive is always free.</Body><Button title="See Farbeat Pro" onPress={() => router.replace('/paywall')} /></Screen>;
  }
  const unlockAt = type === 'date' ? parseUnlockDate(dateText) : null;
  const valid = title.trim().length > 0 && body.trim().length > 0 && (type !== 'date' || unlockAt != null) && !!pair?.partner;

  const save = async () => {
    if (!pair?.partner || !session) return;
    setBusy(true); setErr(null);
    try {
      await createLetter({ coupleId: pair.couple.id, authorId: session.user.id, recipientId: pair.partner.id, title: title.trim(), body: body.trim(), unlockType: type, unlockAt });
      await qc.invalidateQueries({ queryKey: qk.letters(pair.couple.id) });
      router.back();
    } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  };
  const input = { backgroundColor: c.surfaceAlt, color: c.text, borderRadius: radii.md, padding: spacing.md, fontSize: 16, fontFamily: fonts.medium, marginVertical: spacing.sm };
  return (
    <Screen>
      <ScrollView keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: 'row', justifyContent: 'flex-start', marginBottom: spacing.sm }}>
          <IconButton icon={CloseIcon} label="Close" onPress={() => router.back()} />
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
        {type === 'date' && <TextInput value={dateText} onChangeText={setDateText} placeholder="YYYY-MM-DD" placeholderTextColor={c.textMuted} keyboardType="numbers-and-punctuation" accessibilityLabel="Unlock date" style={input} />}
        {type === 'reunion' && <Body muted>Opens on your next visit date, or when you both tap "We're together".</Body>}
        <Button title="Seal and send" onPress={save} disabled={!valid || busy} />
        {err && <Body style={{ color: c.warning }}>{err}</Body>}
      </ScrollView>
    </Screen>
  );
}
