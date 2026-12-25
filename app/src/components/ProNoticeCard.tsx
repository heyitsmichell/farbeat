// Today notice for the payer when the store is retrying the payment. The partner sees nothing. "Not now" hides it for 24 hours.
import { useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { useProStatus } from '../lib/pro';
import { prefs } from '../lib/mmkv';
import { STORE_SUBSCRIPTIONS_URL } from '../lib/purchases';
import { graceNotice, noticeSnoozed, shortDate } from '../lib/proLogic';
import { Button, Card } from '../ui';
import { useTheme } from '../theme/useTheme';
import { fonts, spacing } from '../theme/tokens';

const KEY = 'pro_notice_snoozed_at';
const readSnooze = (): number | null => { try { const v = prefs.getString(KEY); return v ? Number(v) : null; } catch { return null; } };

export function ProNoticeCard() {
  const { c } = useTheme();
  const { status } = useProStatus();
  const [snoozedAt, setSnoozedAt] = useState<number | null>(readSnooze);
  const grace = graceNotice(status);
  if (!grace || noticeSnoozed(snoozedAt)) return null;
  const notNow = () => { const t = Date.now(); try { prefs.set(KEY, String(t)); } catch { /* best effort */ } setSnoozedAt(t); };
  return (
    <Card style={{ backgroundColor: c.butterTint, borderWidth: 0, marginBottom: spacing.md }}>
      <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 20, color: c.onButter }}>Your payment didn’t go through</Text>
      <Text style={{ fontFamily: fonts.medium, fontSize: 15, color: c.onButter, marginTop: 4 }}>
        {`Farbeat Pro stays on for both of you${grace.until ? ` until ${shortDate(grace.until)}` : ''}.`}
      </Text>
      <View style={{ marginTop: spacing.sm }}>
        <Button title="Update payment" onPress={() => void Linking.openURL(STORE_SUBSCRIPTIONS_URL)} />
        <Button title="Not now" variant="ghost" onPress={notNow} />
      </View>
    </Card>
  );
}
