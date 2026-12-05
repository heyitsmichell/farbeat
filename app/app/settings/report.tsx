import { useState } from 'react';
import { Linking, Platform, ScrollView, Switch, TextInput, View } from 'react-native';
import { KeyboardAvoid } from '../../src/components/KeyboardAvoid';
import { useRouter } from 'expo-router';
import Constants from 'expo-constants';
import * as Sentry from '@sentry/react-native';
import { Body, Button, Caption, Card, H1, Screen } from '../../src/ui';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { Mochi } from '../../src/components/Mochi';
import { SUPPORT_EMAIL } from '../../src/lib/links';
import { REPORT_MAX, sendReport } from '../../src/lib/unpairApi';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii, spacing } from '../../src/theme/tokens';
import { useT } from '../../src/i18n';

export default function ReportProblem() {
  const { c } = useTheme();
  const t = useT();
  const router = useRouter();
  const [text, setText] = useState('');
  const [logs, setLogs] = useState(true);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const send = async () => {
    setErr(null);
    try {
      const r = sendReport({ text, includeLogs: logs, platform: Platform.OS, version: Constants.expoConfig?.version ?? t('settings.report.unknown') }, Sentry as never, SUPPORT_EMAIL);
      if (r.via === 'mailto') await Linking.openURL(r.url);
      setDone(true);
    } catch {
      setErr(t('settings.report.sendError'));
    }
  };
  if (done) {
    return (
      <Screen>
        <BackRow />
        <View style={{ alignItems: 'center', gap: spacing.md, marginTop: spacing.xl }}>
          <Mochi mood="happy" size={110} />
          <H1>{t('settings.report.thanks')}</H1>
          <Body muted style={{ textAlign: 'center' }}>{t('settings.report.thanksBody')}</Body>
          <Button title={t('settings.report.backToSettings')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/settings'))} />
        </View>
      </Screen>
    );
  }
  return (
    <Screen style={{ padding: 0 }}>
      <KeyboardAvoid behavior="padding" style={{ flex: 1 }}>
      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 32 }}>
        <BackRow />
        <H1>{t('settings.report.title')}</H1>
        <Body muted>{t('settings.report.intro')}</Body>
        <TextInput
          value={text} onChangeText={setText} multiline maxLength={REPORT_MAX} placeholder={t('settings.report.placeholder')} placeholderTextColor={c.textMuted}
          accessibilityLabel={t('settings.report.inputA11y')} textAlignVertical="top"
          style={{ minHeight: 160, marginTop: spacing.md, padding: spacing.md, borderRadius: radii.card, borderWidth: 1.5, borderColor: c.border, backgroundColor: c.surface, color: c.text, fontFamily: fonts.medium, fontSize: 16 }}
        />
        <Caption style={{ textAlign: 'right' }}>{`${text.length} / ${REPORT_MAX}`}</Caption>
        <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: spacing.sm }}>
          <View style={{ flex: 1 }}>
            <Body>{t('settings.report.logs')}</Body>
            <Caption>{t('settings.report.logsHint')}</Caption>
          </View>
          <Switch value={logs} onValueChange={setLogs} accessibilityLabel={t('settings.report.logs')} trackColor={{ true: c.primary, false: c.border }} thumbColor={logs ? c.onPrimary : c.textMuted} />
        </Card>
        <Caption style={{ marginTop: spacing.xs }}>{t('settings.report.noShots')}</Caption>
        {err ? <Body style={{ color: c.warning, marginTop: spacing.sm }}>{err}</Body> : null}
        <View style={{ marginTop: spacing.md }}><Button title={t('settings.report.send')} onPress={() => void send()} disabled={text.trim().length === 0} /></View>
      </ScrollView>
      </KeyboardAvoid>
    </Screen>
  );
}
