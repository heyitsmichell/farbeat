import { useState } from 'react';
import { Linking, Platform, ScrollView, Switch, TextInput, View } from 'react-native';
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

export default function ReportProblem() {
  const { c } = useTheme();
  const router = useRouter();
  const [text, setText] = useState('');
  const [logs, setLogs] = useState(true);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const send = async () => {
    setErr(null);
    try {
      const r = sendReport({ text, includeLogs: logs, platform: Platform.OS, version: Constants.expoConfig?.version ?? 'unknown' }, Sentry as never, SUPPORT_EMAIL);
      if (r.via === 'mailto') await Linking.openURL(r.url);
      setDone(true);
    } catch {
      setErr('We could not send that. Please try again, or email us from Help.');
    }
  };
  if (done) {
    return (
      <Screen>
        <BackRow />
        <View style={{ alignItems: 'center', gap: spacing.md, marginTop: spacing.xl }}>
          <Mochi mood="happy" size={110} />
          <H1>Thanks, we've got it</H1>
          <Body muted style={{ textAlign: 'center' }}>We read every note. If we need more detail, we will write back.</Body>
          <Button title="Back to settings" onPress={() => (router.canGoBack() ? router.back() : router.replace('/settings'))} />
        </View>
      </Screen>
    );
  }
  return (
    <Screen style={{ padding: 0 }}>
      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 32 }}>
        <BackRow />
        <H1>Report a problem</H1>
        <Body muted>Tell us what went wrong and what you expected. The more detail, the easier it is to fix.</Body>
        <TextInput
          value={text} onChangeText={setText} multiline maxLength={REPORT_MAX} placeholder="What happened?" placeholderTextColor={c.textMuted}
          accessibilityLabel="Describe the problem" textAlignVertical="top"
          style={{ minHeight: 160, marginTop: spacing.md, padding: spacing.md, borderRadius: radii.card, borderWidth: 1.5, borderColor: c.border, backgroundColor: c.surface, color: c.text, fontFamily: fonts.medium, fontSize: 16 }}
        />
        <Caption style={{ textAlign: 'right' }}>{`${text.length} / ${REPORT_MAX}`}</Caption>
        <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: spacing.sm }}>
          <View style={{ flex: 1 }}>
            <Body>Include app logs</Body>
            <Caption>Recent error reports from this phone. Never your messages or photos.</Caption>
          </View>
          <Switch value={logs} onValueChange={setLogs} accessibilityLabel="Include app logs" trackColor={{ true: c.primary, false: c.border }} thumbColor={logs ? c.onPrimary : c.textMuted} />
        </Card>
        <Caption style={{ marginTop: spacing.xs }}>Screenshots are not supported here yet. Describe what you saw, or email us a picture from Help.</Caption>
        {err ? <Body style={{ color: c.warning, marginTop: spacing.sm }}>{err}</Body> : null}
        <View style={{ marginTop: spacing.md }}><Button title="Send" onPress={() => void send()} disabled={text.trim().length === 0} /></View>
      </ScrollView>
    </Screen>
  );
}
