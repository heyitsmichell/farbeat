import { useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useProGate } from '../../../src/components/ProMomentSheet';
import { ProChip } from '../../../src/components/ProBits';
import { KeyboardAvoid } from '../../../src/components/KeyboardAvoid';
import { BackRow } from '../../../src/components/PlaceholderScreen';
import { useForfeitCards, useGame, useGameActions } from '../../../src/lib/gamesHooks';
import { forfeitCardsForGame } from '../../../src/lib/games';
import { useMyCouple } from '../../../src/lib/AppProvider';
import { friendlyError } from '../../../src/lib/errors';
import { Body, Button, Card, H1, PressableScale, Screen } from '../../../src/ui';
import { useTheme } from '../../../src/theme/useTheme';
import { fonts, radii, spacing } from '../../../src/theme/tokens';
import { useT } from '../../../src/i18n';
import { goBack } from '../../../src/lib/goBack';

export default function ForfeitPick() {
  const t = useT(); const { c } = useTheme(); const { id = '' } = useLocalSearchParams<{ id: string }>();
  const game = useGame(id); const cards = useForfeitCards(); const act = useGameActions(); const gate = useProGate(); const pair = useMyCouple();
  const visibleCards = forfeitCardsForGame(cards.data ?? [], id);
  const [card, setCard] = useState<string | null>(null); const [custom, setCustom] = useState(''); const [useCustom, setUseCustom] = useState(false); const [error, setError] = useState<unknown>(null);
  const name = pair.data?.partner?.display_name ?? t('games.partnerThem');
  const send = async () => {
    setError(null);
    if (useCustom && !gate.check('forfeit_custom')) return;
    try { await act.forfeit(id, useCustom ? null : card, useCustom ? custom.trim() : null); goBack(); }
    catch (e) { if (!gate.handleError(e)) setError(e); }
  };
  const retryLoad = () => { void Promise.all([game.refetch(), cards.refetch()]); };
  return <Screen><BackRow/><KeyboardAvoid behavior="padding" style={{ flex: 1 }}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: spacing.md, paddingBottom: spacing.xl }}>
    <H1>{t('games.forfeitTitle')}</H1><Body muted>{t('games.forfeitIntro', { name })}</Body>
    {game.isError || cards.isError ? <View style={{ gap: spacing.sm }}><Text accessibilityRole="alert" style={{ fontFamily: fonts.medium, color: c.warning }}>{friendlyError(game.error ?? cards.error)}</Text><Button title={t('games.tryAgain')} variant="ghost" onPress={retryLoad}/></View> : null}
    {visibleCards.map((x) => <PressableScale key={x.id} onPress={() => { setCard(x.id); setUseCustom(false); }} accessibilityRole="radio" accessibilityLabel={`${x.title}. ${x.body}`} accessibilityState={{ selected: !useCustom && card === x.id }} style={{ borderRadius: radii.card, borderWidth: card === x.id && !useCustom ? 2.5 : 1.5, borderColor: card === x.id && !useCustom ? c.primary : c.border, backgroundColor: c.surface, padding: spacing.md }}><Text style={{ fontFamily: fonts.bold, fontSize: 17, color: c.text }}>{x.title}</Text><Body muted>{x.body}</Body></PressableScale>)}
    {cards.isError ? <Text accessibilityRole="alert" style={{ fontFamily: fonts.medium, color: c.warning }}>{friendlyError(cards.error)}</Text> : null}
    <PressableScale onPress={() => { if (gate.check('forfeit_custom')) { setUseCustom(true); setCard(null); } }} accessibilityRole="radio" accessibilityLabel={t('games.writeYourOwn')} accessibilityState={{ selected: useCustom }} style={{ borderRadius: radii.card, borderWidth: useCustom ? 2.5 : 1.5, borderColor: useCustom ? c.primary : c.border, backgroundColor: c.surface, padding: spacing.md }}><View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={{ fontFamily: fonts.bold, fontSize: 17, color: c.text }}>{t('games.writeYourOwn')}</Text><ProChip label={t('games.pro')} /></View>{useCustom ? <TextInput value={custom} onChangeText={(v) => setCustom(v.slice(0, 140))} maxLength={140} placeholder={t('games.customPlaceholder')} placeholderTextColor={c.textMuted} accessibilityLabel={t('games.customPlaceholder')} style={{ minHeight: 48, marginTop: spacing.sm, borderWidth: 1.5, borderColor: c.border, borderRadius: radii.input, paddingHorizontal: spacing.md, color: c.text, backgroundColor: c.bg }} /> : null}</PressableScale>
    {error ? <Text accessibilityRole="alert" style={{ fontFamily: fonts.medium, color: c.warning }}>{friendlyError(error)}</Text> : null}
    <Button title={t('games.sendTo', { name })} onPress={() => void send()} disabled={act.busy || (!useCustom && !card) || (useCustom && (custom.trim().length < 1 || custom.trim().length > 140)) || game.data?.result == null} />
  </ScrollView></KeyboardAvoid>{gate.sheet}</Screen>;
}
