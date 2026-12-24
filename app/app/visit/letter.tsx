// A letter for after goodbye: written during the visit, sealed once, opened by the partner after the leave time.
// Writing is Farbeat Pro. The words are never stored on the phone.
import { useCallback, useRef, useState } from 'react';
import { Alert, ScrollView, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Body, Button, Card, H1, LoadingSkeleton, PressableScale, Screen } from '../../src/ui';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { InlineError } from '../../src/components/InlineError';
import { KeyboardAvoid } from '../../src/components/KeyboardAvoid';
import { VisitProSheet } from '../../src/components/visit/VisitProSheet';
import { WaxSeal } from '../../src/components/visit/WaxSeal';
import { useUses24h } from '../../src/lib/clockFormat';
import { addLetterBody, createLetter, findMyLetter, sealedGoodbyeQuery } from '../../src/lib/delightApi';
import { friendlyError, isProRequired } from '../../src/lib/errors';
import { BODY_MAX, COUNTER_FROM, LETTER_TITLE, letterPage, opensLine, sealOnce, type LetterPage } from '../../src/lib/goodbyeLetter';
import { useIsLive, useProStatus } from '../../src/lib/pro';
import { useReleasedExit } from '../../src/lib/useReleasedExit';
import { useNow, usePeople, useVisit } from '../../src/lib/visitHooks';
import { travelerOf, zoneFor } from '../../src/lib/visitLogic';
import { qk } from '../../src/sync/realtime';
import { uuidv7 } from '../../src/sync/uuidv7';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, paperCard, radii, spacing } from '../../src/theme/tokens';

/** Why there is nothing to write right now, and where to go instead. */
const CLOSED: Record<Exclude<LetterPage, 'write'>, { line: string; button: string; to: string }> = {
  no_leave: { line: 'Add when the visit ends first. The letter opens after that.', button: 'Add the leave time', to: '/visit/plan' },
  no_visit: { line: 'A goodbye letter belongs to a visit, and none is open right now. Your letters are still here.', button: 'Go to Letters', to: '/letters' },
  ended: { line: 'The goodbye has passed, so this one can’t be sealed any more. You can still write a letter.', button: 'Go to Letters', to: '/letters' },
};

export default function GoodbyeLetter() {
  const { c } = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const q = useVisit();
  const { pair, zones, partner, myId, ready } = usePeople();
  const pro = useProStatus();
  const live = useIsLive();
  const use24 = useUses24h();
  const now = useNow();

  const coupleId = pair?.couple.id ?? '';
  const visit = q.data?.visit ?? null;
  const sealedQuery = useQuery(sealedGoodbyeQuery(coupleId, myId, visit?.id ?? ''));

  const [text, setText] = useState('');
  const [phase, setPhase] = useState<'writing' | 'sending' | 'sealed'>('writing');
  const [error, setError] = useState<string | null>(null);
  const [another, setAnother] = useState(false); // "Write another" after one is sealed
  const [earlier, setEarlier] = useState(false); // a first try got through with other words
  const [asked, setAsked] = useState(false); // the Pro sheet, opened by a press or a PRO_REQUIRED answer
  const [onTop, setOnTop] = useState(true);
  // The sheet is a modal: put it away while the paywall (or anything else) is over this screen.
  useFocusEffect(useCallback(() => { setOnTop(true); return () => { setOnTop(false); setAsked(false); }; }, []));

  const busy = useRef(false); // from the question until the answer, so a double press sends once
  const attempt = useRef({ id: uuidv7(), tried: false });

  const words = text.trim();
  const page = letterPage(visit, now);
  const locked = pro.known && !pro.pro; // unknown status: neither a lock nor a paywall
  const writing = !!words || phase !== 'writing'; // words on screen are never replaced by another state
  const showSealed = phase !== 'sealed' && (earlier || (!writing && page === 'write' && sealedQuery.data === true && !another));
  const gate = locked && page === 'write' && !writing && sealedQuery.data !== undefined && !showSealed;

  const dirty = !!words && phase !== 'sealed';
  const leave = useReleasedExit(dirty, (discard) => {
    if (busy.current) return; // wait for the answer
    Alert.alert('Discard your letter?', 'It has not been sealed.', [
      { text: 'Keep writing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: discard },
    ]);
  });
  const goBack = () => { if (router.canGoBack()) router.back(); else router.replace('/'); };

  const openPro = () => { setAsked(true); void pro.refetch(); };
  const closePro = () => {
    setAsked(false);
    if (gate) goBack();
  };

  const send = async () => {
    if (!pair?.partner) {
      busy.current = false;
      return;
    }
    setPhase('sending');
    setError(null);
    const { id, tried } = attempt.current;
    attempt.current.tried = true;
    const letter = {
      id, coupleId: pair.couple.id, authorId: myId, recipientId: pair.partner.id,
      title: LETTER_TITLE, body: words, unlockType: 'after_visit' as const,
    };
    try {
      const result = await sealOnce(tried, words, {
        find: () => findMyLetter(id),
        create: () => createLetter(letter),
        addBody: () => addLetterBody(id, words),
      });
      if (result === 'sealed') setPhase('sealed');
      else {
        setEarlier(true);
        setPhase('writing');
      }
      void qc.invalidateQueries({ queryKey: qk.letters(pair.couple.id) });
    } catch (e) {
      setPhase('writing');
      setError(friendlyError(e));
      if (isProRequired(e)) openPro();
      else void pro.refetch(); // a lapsed couple is refused without that code
    } finally {
      busy.current = false;
    }
  };

  const seal = () => {
    if (busy.current || !words) return;
    if (locked) {
      openPro();
      return;
    }
    if (page !== 'write') {
      setError(CLOSED[page].line);
      return;
    }
    busy.current = true;
    const release = () => { busy.current = false; };
    Alert.alert('Seal this letter?', `You can’t change it once it’s sealed. ${partner ?? 'Your person'} is told there is a letter, not what it says.`, [
      { text: 'Not yet', style: 'cancel', onPress: release },
      { text: 'Seal it', onPress: () => { void send(); } },
    ], { cancelable: true, onDismiss: release });
  };

  const writeAnother = () => {
    attempt.current = { id: uuidv7(), tried: false };
    setEarlier(false);
    setAnother(true);
  };

  // The line being written stays above the keyboard: follow the end of the letter while the cursor is there.
  // Elsewhere in the text the platform is left to place it.
  const scroller = useRef<ScrollViewInstance>(null);
  const atEnd = useRef(true);
  const typing = useRef(false);
  const follow = () => {
    if (typing.current && atEnd.current) requestAnimationFrame(() => scroller.current?.scrollToEnd({ animated: true }));
  };

  const header = (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <BackRow />
        <View accessible accessibilityLabel="Farbeat Pro" style={{ backgroundColor: c.lavenderTint, borderRadius: radii.chip, paddingHorizontal: 9, minHeight: 26, justifyContent: 'center' }}>
          <Text maxFontSizeMultiplier={1.5} style={{ fontFamily: fonts.bold, fontSize: 13, color: c.onLavender }}>Pro</Text>
        </View>
      </View>
      <H1 style={{ marginBottom: spacing.md }}>A letter for after goodbye</H1>
    </>
  );
  const failed = q.isError ? <InlineError message={friendlyError(q.error)} onRetry={() => void q.refetch()} busy={q.isFetching} /> : null;

  /** Everything that is not the paper: loading, failures, a closed door, or one already sealed. */
  const instead = () => {
    if (writing && !showSealed) return null;
    if (showSealed) {
      return (
        <Card>
          <Body style={{ textAlign: 'center' }}>You sealed a letter for after goodbye.</Body>
          {earlier ? <Body muted style={{ textAlign: 'center' }}>Your first try did go through, so it holds the words from then.</Body> : null}
          <PressableScale onPress={writeAnother} accessibilityLabel="Write another" style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.link }}>Write another</Text>
          </PressableScale>
        </Card>
      );
    }
    if (!q.data) return q.isError ? null : <LoadingSkeleton rows={3} />;
    if (page !== 'write') {
      const closed = CLOSED[page];
      return (
        <Card>
          <Body style={{ textAlign: 'center' }}>{closed.line}</Body>
          <Button title={closed.button} onPress={() => router.push(closed.to as never)} />
        </Card>
      );
    }
    if (sealedQuery.data === undefined) {
      return sealedQuery.isError
        ? <InlineError message={friendlyError(sealedQuery.error)} onRetry={() => void sealedQuery.refetch()} busy={sealedQuery.isFetching} />
        : <LoadingSkeleton rows={3} />;
    }
    return null;
  };
  const other = instead();

  // Without the place's zone, mine has to be loaded before the time can be trusted.
  const placeTz = visit ? visit.place_tz || (ready ? zoneFor(travelerOf(visit.traveler_id, myId), zones) : null) : null;
  const opens = visit?.leave_at && placeTz ? opensLine(visit.leave_at, placeTz, zones.mine, use24, now) : null;

  return (
    <Screen style={{ padding: 0 }}>
      <KeyboardAvoid behavior="padding" style={{ flex: 1 }}>
        <ScrollView ref={scroller} style={{ flex: 1 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}
          onLayout={follow} onContentSizeChange={follow} contentContainerStyle={{ flexGrow: 1, padding: spacing.lg }}>
          {header}
          {failed}
          {other ?? (
            <View style={{ flexGrow: 1, minHeight: 320, backgroundColor: paperCard.paper, borderRadius: radii.card, padding: spacing.xl, boxShadow: '0px 8px 20px rgba(120,60,80,0.10)' }}>
              <TextInput value={text} onChangeText={(v) => { setText(v); setError(null); }} maxLength={BODY_MAX} multiline scrollEnabled={false}
                editable={phase === 'writing'} placeholder={`Dear ${partner ?? 'you'},`} placeholderTextColor={paperCard.muted} accessibilityLabel="Your letter"
                onFocus={() => { typing.current = true; follow(); }} onBlur={() => { typing.current = false; }}
                onSelectionChange={(e) => { atEnd.current = e.nativeEvent.selection.end >= text.length; }}
                style={{ flexGrow: 1, fontFamily: fonts.hand, fontSize: 22, lineHeight: 29, color: paperCard.ink, padding: 0, textAlignVertical: 'top' }} />
              {text.length >= COUNTER_FROM ? <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: paperCard.muted, marginTop: spacing.sm }}>{`${text.length} of ${BODY_MAX}`}</Text> : null}
              <View style={{ alignSelf: 'flex-end', marginTop: spacing.md }}>
                <WaxSeal stamped={phase === 'sealed'} />
              </View>
            </View>
          )}
        </ScrollView>
        {other ? null : (
          <View style={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.md, gap: spacing.sm }}>
            {phase === 'sealed' ? (
              <>
                <Text accessibilityLiveRegion="polite" accessibilityRole="alert" style={{ fontFamily: fonts.semibold, fontSize: 15, color: c.textMuted, textAlign: 'center' }}>Sealed. It opens after goodbye.</Text>
                <Button title="Done" onPress={() => leave(goBack)} />
              </>
            ) : (
              <>
                {error ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.text, textAlign: 'center' }}>{error}</Text> : null}
                {opens ? <Text style={{ fontFamily: fonts.semibold, fontSize: 15, color: c.textMuted, textAlign: 'center' }}>{opens}</Text> : null}
                <Button title={phase === 'sending' ? 'Sealing...' : 'Seal it'} disabled={!words || phase === 'sending'} onPress={seal} />
              </>
            )}
          </View>
        )}
      </KeyboardAvoid>
      <VisitProSheet visible={onTop && !live && (gate || asked)} onClose={closePro} />
    </Screen>
  );
}
