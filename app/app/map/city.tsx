// "Your city" in Settings and behind your own Mochi on the map: change it, share its weather, or hide it.
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { InlineError } from '../../src/components/InlineError';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { SwitchRow } from '../../src/components/map/Bits';
import { CitySheet } from '../../src/components/map/CitySheet';
import { useT } from '../../src/i18n';
import type { City } from '../../src/lib/cities';
import { friendlyError } from '../../src/lib/errors';
import { setHomeCity, setHomeOptions, useRefreshMap, useWorld } from '../../src/lib/mapApi';
import { usePeople } from '../../src/lib/visitHooks';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, spacing } from '../../src/theme/tokens';
import { Body, Button, Caption, Card, H1, LoadingSkeleton, Screen } from '../../src/ui';

export default function YourCity() {
  const t = useT();
  const { c } = useTheme();
  const { partner } = usePeople();
  const refresh = useRefreshMap();
  const q = useWorld();
  const mine = q.data?.mine;
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // what was just switched, until the server's answer is here
  const [wish, setWish] = useState<{ hidden?: boolean; weather?: boolean }>({});
  const hidden = wish.hidden ?? mine?.hidden ?? false;
  const weather = !hidden && (wish.weather ?? mine?.weather ?? false);
  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setError(null);
    try { await work(); setPicking(false); await refresh('weather'); } catch (e) { setError(friendlyError(e)); } finally { setWish({}); setBusy(false); }
  };
  const pick = (city: City) => void run(() => setHomeCity(city));
  const set = (o: { hidden?: boolean; weather?: boolean }) => { if (busy) return; setWish(o); void run(() => setHomeOptions(o)); };
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ gap: spacing.md, paddingBottom: spacing.lg }}>
        <View><BackRow /><H1 style={{ marginBottom: spacing.xs }}>{t('map.city.title')}</H1><Body muted>{partner ? t('map.city.subName', { name: partner }) : t('map.city.subThey')}</Body></View>
        {!q.data ? (q.isError ? <InlineError message={t('map.status.failed')} busy={q.isFetching} onRetry={() => void q.refetch()} /> : <LoadingSkeleton rows={2} />) : (
          <>
            <Card style={{ marginBottom: 0, gap: spacing.sm }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 18, color: c.text }}>{mine?.label ?? t('map.city.rowNone')}</Text>
              {mine?.region ? <Body muted>{mine.region}</Body> : null}
              {hidden ? <Caption>{t('map.city.hidden')}</Caption> : null}
              <Button title={t(mine ? 'map.city.change' : 'map.city.choose')} variant="ghost" onPress={() => { setError(null); setPicking(true); }} disabled={busy} />
            </Card>
            {mine ? (
              <>
                <SwitchRow label={partner ? t('map.city.weatherName', { name: partner }) : t('map.city.weatherThey')} hint={t(weather ? 'map.city.weatherOn' : 'map.city.weatherOff')} value={weather} disabled={busy || hidden} onChange={(v) => set({ weather: v })} />
                <SwitchRow label={t('map.city.hide')} hint={partner ? t('map.city.hideName', { name: partner }) : t('map.city.hideThey')} value={hidden} disabled={busy} onChange={(v) => set({ hidden: v })} />
              </>
            ) : null}
            {error && !picking ? <Text accessibilityRole="alert" style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.warning }}>{error}</Text> : null}
          </>
        )}
      </ScrollView>
      <CitySheet visible={picking} title={t('map.city.choose')} error={error} busy={busy} onPick={pick} onClose={() => { if (!busy) setPicking(false); }} />
    </Screen>
  );
}
