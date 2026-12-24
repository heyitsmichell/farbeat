// F6: open a letter. Received letters go through open_letter (server enforces the unlock rule); authors read their own.
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams } from 'expo-router';
import { Lock, LockOpen } from 'lucide-react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth, useMyCouple } from '../../src/lib/AppProvider';
import { fetchLetterBody, fetchLetters, markTogether, openLetter } from '../../src/lib/delightApi';
import { detailView, formatDayLong, unlockHint } from '../../src/lib/delight/letters';
import { errorCode, friendlyError } from '../../src/lib/errors';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { Body, Button, Card, H1, Screen } from '../../src/ui';
import { haptics } from '../../src/theme/haptics';
import { useT } from '../../src/i18n';
import { useTheme } from '../../src/theme/useTheme';
import { SheetModal } from '../../src/components/SheetModal';
import { fonts, spacing } from '../../src/theme/tokens';
import { maybeAskForReview } from '../../src/lib/review';
import { qk } from '../../src/sync/realtime';
import { OFFLINE_TEXT, offlineNoData } from '../../src/lib/queryState';
import { goBack } from '../../src/lib/goBack';
import { LinkButton } from '../../src/components/dates/live/Bits';
import { ReportSheet } from '../../src/components/safety/ReportSheet';

function NotYetSheet({ text, onClose }: { text: string | null; onClose: () => void }) {
  const { c } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  return (
    <SheetModal visible={!!text} onClose={onClose} closeLabel={t('letters.notYet.close')} scrimColor="rgba(40,24,30,0.45)">
        <View style={{ backgroundColor: c.bg, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: spacing.lg, paddingBottom: Math.max(insets.bottom, spacing.xl), gap: spacing.sm }}>
          <Text accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 24, color: c.text }}>{t('letters.notYet.title')}</Text>
          <Text style={{ fontFamily: fonts.medium, fontSize: 16, color: c.textMuted }}>{text}</Text>
          <Button title={t('letters.notYet.gotIt')} onPress={onClose} />
        </View>
    </SheetModal>
  );
}

export default function LetterScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c } = useTheme();
  const qc = useQueryClient();
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const me = session?.user.id ?? '';
  const cid = pair?.couple.id;
  const name = pair?.partner?.display_name ?? 'They';
  const list = useQuery({ queryKey: cid ? qk.letters(cid) : ['letters'], queryFn: () => fetchLetters(cid!), enabled: !!cid });
  const letter = list.data?.find((l) => l.id === id);
  const view = letter ? detailView(letter, me) : null;
  const readable = view === 'letter';
  const body = useQuery({ queryKey: ['letter-body', id], queryFn: () => fetchLetterBody(id), enabled: !!letter && readable });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notYet, setNotYet] = useState<string | null>(null);
  const [report, setReport] = useState(false);
  const t = useT();
  useEffect(() => { setErr(null); }, [id]);

  if (!letter) return <Screen><BackRow /><Body muted>{list.isLoading ? 'Loading…' : offlineNoData(list) ? OFFLINE_TEXT : 'Letter not found.'}</Body></Screen>;
  const at = letter.unlock_at ? new Date(letter.unlock_at) : null;
  const afterVisit = letter.unlock_type === 'after_visit';
  const notYetText = afterVisit ? `This one opens after goodbye. ${name} sealed it for then.`
    : letter.unlock_type === 'reunion' ? "This one opens when you're together."
    : `This one opens on ${at ? formatDayLong(at) : 'a special day'}. ${name} sealed it just for that day.`;
  const open = async () => {
    setBusy(true); setErr(null);
    try {
      await openLetter(letter.id); haptics.letterOpen();
      await qc.invalidateQueries({ queryKey: qk.letters(cid!) }); await qc.invalidateQueries({ queryKey: ['letter-body', id] });
      void maybeAskForReview('letter-opened');
    } catch (e) {
      if (errorCode(e) === 'LETTER_LOCKED') setNotYet(notYetText); else setErr(friendlyError(e));
    } finally { setBusy(false); }
  };
  const seal = (unlocked: boolean) => (
    <View style={{ alignSelf: 'center', width: 132, height: 132, borderRadius: 66, backgroundColor: c.glow, alignItems: 'center', justifyContent: 'center', marginVertical: spacing.lg }}>
      <View style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center' }}>
        {unlocked ? <LockOpen size={38} color={c.onPrimary} /> : <Lock size={38} color={c.onPrimary} />}
      </View>
    </View>
  );
  return (
    <Screen>
      <BackRow />
      {readable ? (
        <>
          <H1>{letter.title}</H1>
          <ScrollView>
            <Card><Body>{body.data?.body ?? (body.isLoading ? 'Opening…' : offlineNoData(body) ? OFFLINE_TEXT : '')}</Body></Card>
            {letter.author_id !== me ? <LinkButton title={t('safety.report.item_letter')} onPress={() => setReport(true)} /> : null}
          </ScrollView>
        </>
      ) : view === 'reveal' ? (
        <>
          {seal(!afterVisit)}
          <H1>{afterVisit ? `A letter from ${name}` : `A letter from ${name} is ready`}</H1>
          <Card>
            <Body>{letter.title}</Body>
            <Body muted>{letter.unlock_type === 'date' && at ? `Sealed until ${formatDayLong(at)}` : unlockHint(letter)}</Body>
          </Card>
          <Button title="Open it" onPress={open} disabled={busy} />
          <Button title="Later" variant="ghost" onPress={() => goBack()} />
          {letter.unlock_type === 'reunion' && <Button title="We're together" variant="ghost" onPress={async () => { try { await markTogether(); } catch (e) { setErr(friendlyError(e)); } }} />}
        </>
      ) : (
        <>
          {seal(false)}
          <H1>{letter.title}</H1>
          <Card><Body muted>{`Sealed. ${unlockHint(letter)}`}</Body></Card>
          <Button title="Got it" variant="ghost" onPress={() => goBack()} />
        </>
      )}
      {err && <Body style={{ color: c.warning }}>{err}</Body>}
      {letter.author_id !== me ? (
        <ReportSheet visible={report} kind="letter" itemId={letter.id} name={pair?.partner?.display_name ?? null} onClose={() => setReport(false)}
          onReported={() => { goBack(); if (cid) void qc.invalidateQueries({ queryKey: qk.letters(cid) }); }} />
      ) : null}
      <NotYetSheet text={notYet} onClose={() => setNotYet(null)} />
    </Screen>
  );
}
