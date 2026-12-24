// "If you don't feel safe": block, report, find help, lock the app. Free, and reachable without a partner. Figma 210:10677.
import { useEffect, useState } from 'react';
import { Linking, ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { Body, Caption, Card, H1, PressableScale, Screen } from '../../src/ui';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { ErrorLine } from '../../src/components/dates/live/Bits';
import { BlockSheet } from '../../src/components/safety/BlockSheet';
import { useT } from '../../src/i18n';
import { SUPPORT_DIRECTORY_URL, useBlocks, useSafetyPerson, type SafetyPerson } from '../../src/lib/safetyApi';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii, spacing } from '../../src/theme/tokens';

export default function Safety() {
  const { c } = useTheme();
  const t = useT();
  const router = useRouter();
  const { block } = useLocalSearchParams<{ block?: string }>();
  const person = useSafetyPerson();
  const blocks = useBlocks().data;
  // Blocking ends the space, which empties `person` while the sheet is still sliding away.
  const [target, setTarget] = useState<SafetyPerson | null>(null);
  const [sheet, setSheet] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const name = person?.name ?? null;
  const openBlock = () => { setTarget(person); setSheet(true); };
  const canBlock = !!person && !person.blocked;
  useEffect(() => {
    if (block !== '1' || !canBlock) return;
    openBlock();
    router.setParams({ block: '' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [block, canBlock]);

  const support = async () => {
    setErr(null);
    try { await Linking.openURL(SUPPORT_DIRECTORY_URL); } catch { setErr(t('safety.supportError')); }
  };
  const row = (title: string, hint: string, onPress: () => void, role: 'link' | 'button' = 'link') => (
    <PressableScale key={title} onPress={onPress} accessibilityRole={role} accessibilityLabel={`${title}. ${hint}`}>
      <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1 }}><Body style={{ fontFamily: fonts.bold }}>{title}</Body><Caption>{hint}</Caption></View>
        <ChevronRight size={18} color={c.textMuted} />
      </Card>
    </PressableScale>
  );
  return (
    <Screen style={{ padding: 0 }}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 32 }}>
        <BackRow />
        <H1>{t('safety.title')}</H1>
        <Body muted>{name ? t('safety.introName', { name }) : t('safety.introThey')}</Body>
        <View style={{ backgroundColor: c.butterTint, borderRadius: radii.md, padding: spacing.md, marginVertical: spacing.md }}>
          <Text maxFontSizeMultiplier={2} style={{ fontFamily: fonts.bold, fontSize: 15, lineHeight: 21, color: c.onButter }}>{t('safety.danger')}</Text>
        </View>
        {canBlock ? row(name ? t('safety.blockName', { name }) : t('safety.blockThey'), person.stillPaired ? t('safety.blockHint') : t('safety.blockHintEnded'), openBlock, 'button') : null}
        {person ? row(name ? t('safety.reportName', { name }) : t('safety.reportThey'), name ? t('safety.reportHintName', { name }) : t('safety.reportHintThey'), () => router.push('/safety/report' as never)) : null}
        {row(t('safety.support'), t('safety.supportHint'), () => void support())}
        <ErrorLine text={err} />
        {/* The rest of Settings needs a partner, so the lock is only offered then. */}
        {person?.stillPaired ? row(t('safety.lock'), t('safety.lockHint'), () => router.push('/settings/app-lock' as never)) : null}
        {blocks?.length ? row(t('safety.blocked'), t('safety.blockedHint'), () => router.push('/safety/blocked' as never)) : null}
      </ScrollView>
      <BlockSheet visible={sheet} person={target} onClose={() => setSheet(false)} onBlocked={() => { if (target?.stillPaired) router.replace('/(onboarding)/pair' as never); }} />
    </Screen>
  );
}
