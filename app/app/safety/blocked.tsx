// Blocked people, with Unblock. Unblocking never pairs anyone. Figma 210:10896, 210:10931.
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { Body, Button, Caption, Card, H1, PressableScale, Screen } from '../../src/ui';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { InlineError } from '../../src/components/InlineError';
import { ErrorLine } from '../../src/components/dates/live/Bits';
import { Sheet } from '../../src/components/visit/Sheet';
import { useT } from '../../src/i18n';
import { friendlyError } from '../../src/lib/errors';
import { OFFLINE_TEXT, offlineNoData } from '../../src/lib/queryState';
import { unblockPerson, useBlocks, type Blocked } from '../../src/lib/safetyApi';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii, spacing } from '../../src/theme/tokens';

export default function BlockedPeople() {
  const { c } = useTheme();
  const t = useT();
  const qc = useQueryClient();
  const q = useBlocks();
  const [who, setWho] = useState<Blocked | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const nameOf = (b: Blocked | null) => b?.name || t('safety.list.fallback');
  const close = () => { if (!busy) setOpen(false); };
  const go = async () => {
    if (!who || busy) return;
    setBusy(true); setErr(null);
    try { await unblockPerson(qc, who.user_id); setOpen(false); } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  };
  return (
    <Screen style={{ padding: 0 }}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 32 }}>
        <BackRow />
        <H1>{t('safety.blocked')}</H1>
        {q.data ? <Body muted style={{ marginBottom: spacing.md }}>{q.data.length ? t('safety.list.intro') : t('safety.list.empty')}</Body>
          : offlineNoData(q) ? <Body muted>{OFFLINE_TEXT}</Body>
            : q.isError ? <InlineError message={friendlyError(q.error)} onRetry={() => void q.refetch()} busy={q.isFetching} />
              : <Body muted>{t('safety.list.loading')}</Body>}
        {(q.data ?? []).map((b) => (
          <Card key={b.user_id} quiet style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
            <View style={{ flexGrow: 1, flexShrink: 1, minWidth: 140 }}>
              <Body style={{ fontFamily: fonts.bold }}>{nameOf(b)}</Body>
              <Caption>{t('safety.list.since', { date: new Date(b.blocked_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) })}</Caption>
            </View>
            <PressableScale onPress={() => { setWho(b); setErr(null); setOpen(true); }} accessibilityLabel={t('safety.list.unblockA11y', { name: nameOf(b) })}
              style={{ minHeight: 44, borderRadius: radii.pill, borderWidth: 2, borderColor: c.edgeRose, paddingHorizontal: spacing.lg, alignItems: 'center', justifyContent: 'center' }}>
              <Text maxFontSizeMultiplier={1.6} style={{ fontFamily: fonts.bold, fontSize: 15, color: c.link }}>{t('safety.list.unblock')}</Text>
            </PressableScale>
          </Card>
        ))}
      </ScrollView>
      <Sheet visible={open} title={t('safety.list.unblockTitle', { name: nameOf(who) })} onClose={close}>
        <Text maxFontSizeMultiplier={1.8} style={{ fontFamily: fonts.medium, fontSize: 15, lineHeight: 22, color: c.textMuted, textAlign: 'center' }}>{t('safety.list.unblockBody')}</Text>
        <ErrorLine text={err} />
        <Button title={busy ? t('safety.list.unblocking') : t('safety.list.unblock')} onPress={() => void go()} disabled={busy} />
        <Button title={t('safety.list.keep')} variant="ghost" onPress={close} disabled={busy} />
      </Sheet>
    </Screen>
  );
}
