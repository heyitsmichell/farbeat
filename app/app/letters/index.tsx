// F6: open-when letters. Sealed envelopes for received letters; mine are always readable. Writing needs Pro, reading never does.
import { useState } from 'react';
import { FlatList, Modal, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Lock, Mail, MailOpen } from 'lucide-react-native';
import { useT } from '../../src/i18n';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useAuth, useMyCouple } from '../../src/lib/AppProvider';
import { fetchLetters } from '../../src/lib/delightApi';
import { letterState, recipientRow, unlockLabel } from '../../src/lib/delight/letters';
import { useProGate } from '../../src/components/ProMomentSheet';
import { PausedBanner } from '../../src/components/ProBits';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { Body, Button, Caption, EmptyState, H1, LoadingSkeleton, PressableScale, Screen, Title } from '../../src/ui';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii, spacing } from '../../src/theme/tokens';
import { qk } from '../../src/sync/realtime';
import { OFFLINE_TEXT, offlineNoData } from '../../src/lib/queryState';


function NotYetSheet({ text, onClose }: { text: string | null; onClose: () => void }) {
  const { c } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  if (!text) return null;
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable accessibilityLabel={t('letters.notYet.close')} onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(40,24,30,0.45)', justifyContent: 'flex-end' }}>
        <Pressable accessible={false} onPress={() => {}} style={{ backgroundColor: c.bg, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: spacing.lg, paddingBottom: Math.max(insets.bottom, spacing.xl), gap: spacing.sm }}>
          <Text accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 24, color: c.text }}>{t('letters.notYet.title')}</Text>
          <Text style={{ fontFamily: fonts.medium, fontSize: 16, color: c.textMuted }}>{text}</Text>
          <Button title={t('letters.notYet.gotIt')} onPress={onClose} />
        </Pressable>
      </Pressable>
    </Modal>
  );
}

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
  const [notYet, setNotYet] = useState<string | null>(null);
  const partnerName = pair?.partner?.display_name ?? 'They';
  return (
    <Screen>
      <BackRow />
      <H1>Letters</H1>
      <PausedBanner id="letters" hasContent={(q.data ?? []).length > 0} />
      <Button title={pro ? 'Write a letter' : 'Write a letter (Farbeat Pro)'} onPress={() => { if (gate.check('letters')) router.push('/letters/compose'); }} />
      <FlatList
        data={q.data ?? []} keyExtractor={(l) => l.id} contentContainerStyle={{ paddingTop: spacing.md }}
        ListEmptyComponent={q.isLoading ? <LoadingSkeleton /> : offlineNoData(q) ? <EmptyState icon={Mail} text={OFFLINE_TEXT} /> : <EmptyState icon={Mail} text="No letters yet. Write one for a day you will need it." />}
        renderItem={({ item: l }) => {
          const mine = l.author_id === me;
          const row = mine ? null : recipientRow(l, me, partnerName, now);
          const sealedMine = mine && !l.opened_at;
          const line = mine ? `You wrote this · ${unlockLabel(l.unlock_type)}${l.opened_at ? ' · opened' : ''}` : row!.line;
          const locked = !!row?.sealed;
          const blocked = locked && !row?.canOpen; // a goodbye letter looks sealed, but its page can be tried
          const go = () => { if (row?.sheet) setNotYet(row.sheet); else router.push({ pathname: '/letters/[id]', params: { id: l.id } }); };
          return (
            <PressableScale onPress={go} accessibilityLabel={`${mine ? 'Letter you wrote' : 'Letter for you'}: ${l.title}. ${line}${locked || sealedMine ? '. Sealed' : !mine && l.opened_at ? '. Opened' : ''}`}
              style={{ backgroundColor: c.surface, borderColor: c.border, borderWidth: 2, borderRadius: radii.lg, padding: spacing.lg, marginBottom: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
              {locked ? (
                <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center' }}><Lock size={22} color={c.onPrimary} /></View>
              ) : sealedMine || (row && letterState(l, me, now) === 'ready') ? <Mail size={28} color={c.primary} /> : <MailOpen size={28} color={c.textMuted} />}
              <View style={{ flex: 1 }}>
                <Title style={{ fontSize: 16 }}>{l.title}</Title>
                <Caption>{line}</Caption>
              </View>
              {!mine && (
                <View style={{ paddingHorizontal: spacing.md, minHeight: 36, justifyContent: 'center', borderRadius: radii.pill, backgroundColor: blocked ? c.surfaceAlt : c.primary, opacity: blocked ? 0.6 : 1 }}>
                  <Text style={{ fontFamily: fonts.semibold, color: blocked ? c.textMuted : c.onPrimary }}>Open</Text>
                </View>
              )}
            </PressableScale>
          );
        }}
      />
      {gate.sheet}
      <NotYetSheet text={notYet} onClose={() => setNotYet(null)} />
    </Screen>
  );
}
