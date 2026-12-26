// Gift a year of Farbeat Pro to your person (design: Gift.dc.html). One payment, no renewal; opens when you choose.
import { useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { KeyboardAvoid } from '../src/components/KeyboardAvoid';
import { useAuth, useMyCouple } from '../src/lib/AppProvider';
import { useMyProfile } from '../src/lib/phase2Hooks';
import { createGiftIntent, useGiftPrice } from '../src/lib/pro';
import { PURCHASES_UNAVAILABLE, PurchasesUnavailableError, isUserCancel, purchaseGiftYear } from '../src/lib/purchases';
import { GIFT_NOTE_MAX, giftOpensAt, shortDate, type GiftWhen } from '../src/lib/proLogic';
import { friendlyError } from '../src/lib/errors';
import { BackRow } from '../src/components/PlaceholderScreen';
import { StoreMissing } from '../src/components/StoreMissing';
import { Body, Button, Caption, H1, PressableScale, Screen } from '../src/ui';
import { haptics } from '../src/theme/haptics';
import { useTheme } from '../src/theme/useTheme';
import { fonts, paperCard, radii, spacing } from '../src/theme/tokens';
import { goBack } from '../src/lib/goBack';
import { useVisit } from '../src/lib/visitHooks';
import { countedTraveler } from '../src/lib/visitLogic';
import { useT } from '../src/i18n';


export default function Gift() {
  const { c } = useTheme();
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const { price, state, retry } = useGiftPrice();
  const { data: myProfile } = useMyProfile();
  const myName = myProfile?.display_name?.trim() || 'you';
  const name = pair?.partner?.display_name ?? 'your person';
  const visit = pair?.couple.next_visit_at && new Date(pair.couple.next_visit_at).getTime() > Date.now() ? pair.couple.next_visit_at : null;
  const t = useT();
  const who = countedTraveler(useVisit().data?.visit, visit ? new Date(visit) : null, session?.user.id ?? '');
  const partnerName = pair?.partner?.display_name;
  const landLabel = who === 'partner' ? (partnerName ? t('visit.giftName', { name: partnerName }) : t('visit.giftThey')) : who === 'both' ? t('visit.giftBoth') : t('visit.giftMe');
  const [when, setWhen] = useState<GiftWhen>('now');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const options: { id: GiftWhen; label: string; text: string }[] = [
    { id: 'now', label: 'Right now', text: 'now' },
    { id: 'week', label: 'In a week', text: 'in a week' },
    { id: 'month', label: 'In a month', text: 'in a month' },
    ...(visit ? [{ id: 'visit' as const, label: landLabel, text: `on landing day, ${shortDate(visit)}` }] : []),
  ];
  const cur = options.find((o) => o.id === when) ?? options[0];

  const gift = async () => {
    if (!price) return;
    const opens = giftOpensAt(cur.id, new Date(), visit);
    if (!opens) return;
    setErr(null); setBusy(true);
    try {
      await createGiftIntent(opens, note.trim().slice(0, GIFT_NOTE_MAX));
      await purchaseGiftYear(session?.user.id);
      haptics.vibeSent();
      setDone(true);
    } catch (e) { if (!isUserCancel(e)) setErr(e instanceof PurchasesUnavailableError ? PURCHASES_UNAVAILABLE : friendlyError(e)); }
    setBusy(false);
  };

  if (done) {
    return (
      <Screen>
        <BackRow />
        <H1>{`Your gift is on its way`}</H1>
        <Body muted>{`${name} gets a year of Farbeat Pro ${cur.text === 'now' ? 'right away' : cur.text}${note.trim() ? ', with your note' : ''}.`}</Body>
        <View style={{ marginTop: spacing.lg }}><Button title="Done" onPress={() => goBack()} /></View>
      </Screen>
    );
  }
  return (
    <Screen>
      <KeyboardAvoid behavior="padding" style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ paddingBottom: spacing.xl }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <BackRow />
        <H1>{`Gift ${name} a year`}</H1>
        <View accessible accessibilityLabel={`Your gift note. ${note.trim() || 'No note yet'}. Opens ${cur.text}`}
          style={{ backgroundColor: paperCard.paper, borderRadius: 6, paddingTop: 26, paddingBottom: 18, paddingHorizontal: 22, transform: [{ rotate: '-1deg' }], marginTop: spacing.md, shadowColor: '#785040', shadowOpacity: 0.14, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 3 }}>
          <View pointerEvents="none" style={{ position: 'absolute', top: -10, left: 110, width: 90, height: 22, backgroundColor: 'rgba(249,211,218,0.85)', transform: [{ rotate: '3deg' }] }} />
          <Text style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: paperCard.accent }}>A YEAR OF FARBEAT PRO</Text>
          <Text style={{ fontFamily: fonts.hand, fontSize: 26, lineHeight: 30, color: paperCard.ink, marginTop: 6 }}>{note.trim() || 'Your note goes here'}</Text>
          <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: paperCard.muted, marginTop: 8 }}>{`from ${myName} · opens ${cur.text}`}</Text>
        </View>

        <Text accessibilityRole="header" style={{ fontFamily: fonts.bold, fontSize: 14, color: c.text, marginTop: spacing.lg, marginBottom: spacing.xs }}>When should it open?</Text>
        <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          {options.map((o) => {
            const on = o.id === when;
            return (
              <PressableScale key={o.id} onPress={() => { haptics.select(); setWhen(o.id); }} accessibilityRole="radio" accessibilityLabel={o.label} accessibilityState={{ checked: on, selected: on }}
                style={{ minHeight: 44, maxWidth: '100%', paddingHorizontal: 14, borderRadius: radii.chip, justifyContent: 'center', backgroundColor: on ? c.blushTint : c.surface, borderWidth: 2, borderColor: on ? c.primary : c.border }}>
                <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: on ? c.onBlush : c.text }}>{o.label}</Text>
              </PressableScale>
            );
          })}
        </View>
        {!visit ? <Caption style={{ marginTop: spacing.xs }}>{t('visit.giftNoVisit')}</Caption> : null}

        <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: c.text, marginTop: spacing.lg, marginBottom: spacing.xs }}>Your note</Text>
        <TextInput value={note} onChangeText={(t) => setNote(t.slice(0, GIFT_NOTE_MAX))} maxLength={GIFT_NOTE_MAX} multiline accessibilityLabel="Your note"
          placeholder="for every morning I can’t be there" placeholderTextColor={c.textMuted}
          style={{ minHeight: 72, borderRadius: radii.input, borderWidth: 1.5, borderColor: c.border, backgroundColor: c.surface, color: c.text, fontFamily: fonts.medium, fontSize: 16, padding: 14, textAlignVertical: 'top' }} />
        <Caption style={{ textAlign: 'right' }}>{`${note.length}/${GIFT_NOTE_MAX}`}</Caption>

        {err ? <Text accessibilityRole="alert" style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.text, marginTop: spacing.sm }}>{err}</Text> : null}
        <View style={{ marginTop: spacing.md, gap: spacing.sm }}>
          {state === 'missing' ? <StoreMissing text={t('proStore.missingGiftText')} /> : null}
          <Button title={busy ? 'One moment…' : price ? `Gift for ${price}` : t(state === 'loading' ? 'proStore.gettingPrice' : 'proStore.tryAgain')}
            onPress={() => { if (price) void gift(); else retry(); }} disabled={busy || state === 'loading' || (!!price && !pair?.partner)} busy={state === 'loading'} />
        </View>
        <Caption style={{ textAlign: 'center' }}>{`One payment, no renewal. It covers you both, and ${name} sees your note when it opens.`}</Caption>
      </ScrollView>
      </KeyboardAvoid>
    </Screen>
  );
}
