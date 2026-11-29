// F6: open-when letters. Sealed envelopes for received letters; mine are always readable. Writing needs Pro, reading never does.
import { FlatList, View } from 'react-native';
import { Mail, MailOpen } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useAuth, useMyCouple } from '../../src/lib/AppProvider';
import { fetchLetters } from '../../src/lib/delightApi';
import { letterState, unlockHint, UNLOCK_LABELS } from '../../src/lib/delight/letters';
import { useProGate } from '../../src/components/ProMomentSheet';
import { PausedBanner } from '../../src/components/ProBits';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { Body, Button, Caption, EmptyState, H1, LoadingSkeleton, PressableScale, Screen, Title } from '../../src/ui';
import { useTheme } from '../../src/theme/useTheme';
import { radii, spacing } from '../../src/theme/tokens';
import { qk } from '../../src/sync/realtime';

export default function Letters() {
  const { c } = useTheme();
  const router = useRouter();
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const me = session?.user.id ?? '';
  const cid = pair?.couple.id;
  const q = useQuery({ queryKey: cid ? qk.letters(cid) : ['letters'], queryFn: () => fetchLetters(cid!), enabled: !!cid });
  const gate = useProGate();
  const pro = gate.pro;
  const now = new Date();
  return (
    <Screen>
      <BackRow />
      <H1>Letters</H1>
      <PausedBanner id="letters" hasContent={(q.data ?? []).length > 0} />
      <Button title={pro ? 'Write a letter' : 'Write a letter (Farbeat Pro)'} onPress={() => { if (gate.check('letters')) router.push('/letters/compose'); }} />
      <FlatList
        data={q.data ?? []} keyExtractor={(l) => l.id} contentContainerStyle={{ paddingTop: spacing.md }}
        ListEmptyComponent={q.isLoading ? <LoadingSkeleton /> : <EmptyState icon={Mail} text="No letters yet. Write one for a day you will need it." />}
        renderItem={({ item: l }) => {
          const st = letterState(l, me, now);
          const mine = l.author_id === me;
          const sealed = mine ? !l.opened_at : st === 'sealed' || st === 'ready';
          return (
            <PressableScale onPress={() => router.push({ pathname: '/letters/[id]', params: { id: l.id } })} accessibilityLabel={`${mine ? 'Letter you wrote' : 'Letter for you'}: ${l.title}. ${mine ? (sealed ? 'Sealed. ' + UNLOCK_LABELS[l.unlock_type] : 'Opened') : sealed ? 'Sealed. ' + unlockHint(l, now) : 'Opened'}`}
              style={{ backgroundColor: c.surface, borderColor: c.border, borderWidth: 2, borderRadius: radii.lg, padding: spacing.lg, marginBottom: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
              {sealed ? <Mail size={28} color={c.primary} /> : <MailOpen size={28} color={c.textMuted} />}
              <View style={{ flex: 1 }}>
                <Title style={{ fontSize: 16 }}>{l.title}</Title>
                <Caption>
                  {mine ? `You wrote this · ${UNLOCK_LABELS[l.unlock_type]}${l.opened_at ? ' · opened' : ''}` : sealed ? unlockHint(l, now) : 'Opened'}
                </Caption>
              </View>
            </PressableScale>
          );
        }}
      />
      {gate.sheet}
    </Screen>
  );
}
