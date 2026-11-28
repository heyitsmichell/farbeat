// F6: open a letter. Received letters go through open_letter (server enforces the unlock rule); authors read their own.
import { useEffect, useState } from 'react';
import { ScrollView } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth, useMyCouple } from '../../src/lib/AppProvider';
import { fetchLetterBody, fetchLetters, markTogether, openLetter } from '../../src/lib/delightApi';
import { letterState, unlockHint } from '../../src/lib/delight/letters';
import { friendlyError } from '../../src/lib/errors';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { Body, Button, Card, H1, Screen } from '../../src/ui';
import { haptics } from '../../src/theme/haptics';
import { useTheme } from '../../src/theme/useTheme';
import { qk } from '../../src/sync/realtime';

export default function LetterScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c } = useTheme();
  const qc = useQueryClient();
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const me = session?.user.id ?? '';
  const cid = pair?.couple.id;
  const list = useQuery({ queryKey: cid ? qk.letters(cid) : ['letters'], queryFn: () => fetchLetters(cid!), enabled: !!cid });
  const letter = list.data?.find((l) => l.id === id);
  const st = letter ? letterState(letter, me) : null;
  const readable = st === 'mine' || st === 'opened';
  const body = useQuery({ queryKey: ['letter-body', id], queryFn: () => fetchLetterBody(id), enabled: !!letter && readable });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setErr(null); }, [id]);

  if (!letter) return <Screen><BackRow /><Body muted>{list.isLoading ? 'Loading…' : 'Letter not found.'}</Body></Screen>;
  const open = async () => {
    setBusy(true); setErr(null);
    try {
      await openLetter(letter.id); haptics.letterOpen();
      await qc.invalidateQueries({ queryKey: qk.letters(cid!) }); await qc.invalidateQueries({ queryKey: ['letter-body', id] });
    } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  };
  return (
    <Screen>
      <BackRow />
      <H1>{letter.title}</H1>
      {readable ? (
        <ScrollView><Card><Body>{body.data?.body ?? (body.isLoading ? 'Opening…' : '')}</Body></Card></ScrollView>
      ) : (
        <>
          <Card><Body muted>{`Sealed. ${unlockHint(letter)}`}</Body></Card>
          <Button title="Open letter" onPress={open} disabled={busy} />
          {letter.unlock_type === 'reunion' && <Button title="We're together" variant="ghost" onPress={async () => { try { await markTogether(); } catch (e) { setErr(friendlyError(e)); } }} />}
        </>
      )}
      {err && <Body style={{ color: c.warning }}>{err}</Body>}
    </Screen>
  );
}
