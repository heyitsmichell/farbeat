// "Choose your city": the first step. The partner sees the city, never an address.
import { useState } from 'react';
import { Platform, ScrollView, Text, View } from 'react-native';
import { KeyboardAvoid } from '../../src/components/KeyboardAvoid';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { CityPicker, SwitchRow, TextButton } from '../../src/components/map/Bits';
import { useT } from '../../src/i18n';
import type { City } from '../../src/lib/cities';
import { friendlyError } from '../../src/lib/errors';
import { goBack } from '../../src/lib/goBack';
import { setHomeCity, setHomeOptions, useRefreshMap } from '../../src/lib/mapApi';
import { showMapToast } from '../../src/lib/mapStore';
import { useMyProfile } from '../../src/lib/phase2Hooks';
import { usePeople } from '../../src/lib/visitHooks';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, spacing } from '../../src/theme/tokens';
import { Body, Button, Card, H1, Screen } from '../../src/ui';

export default function ChooseCity() {
  const t = useT();
  const { c } = useTheme();
  const { partner } = usePeople();
  const refresh = useRefreshMap();
  const { data: profile } = useMyProfile();
  const [city, setCity] = useState<City | null>(null);
  const [picked, setPicked] = useState<boolean | null>(null);
  const weather = picked ?? profile?.weather_lat != null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    if (!city || busy) return;
    setBusy(true); setError(null);
    try {
      await setHomeCity(city);
      if (picked !== null) await setHomeOptions({ weather: picked });
      showMapToast({ text: t('map.city.saved', { city: city.label }) });
      void refresh('weather');
      goBack();
    } catch (e) { setError(friendlyError(e)); } finally { setBusy(false); }
  };
  return (
    <Screen>
      <KeyboardAvoid behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: spacing.md, paddingBottom: spacing.md }}>
          <View><BackRow /><H1 style={{ marginBottom: spacing.xs }}>{t('map.city.choose')}</H1><Body muted>{partner ? t('map.city.subName', { name: partner }) : t('map.city.subThey')}</Body></View>
          {city ? (
            <>
              <Card style={{ marginBottom: 0 }}>
                <Text style={{ fontFamily: fonts.bold, fontSize: 18, color: c.text }}>{city.label}</Text>
                {city.region ? <Body muted>{city.region}</Body> : null}
              </Card>
              <TextButton title={t('map.city.change')} onPress={() => setCity(null)} disabled={busy} />
              <SwitchRow label={partner ? t('map.city.weatherName', { name: partner }) : t('map.city.weatherThey')} hint={t(weather ? 'map.city.weatherOn' : 'map.city.weatherOff')} value={weather} onChange={setPicked} disabled={busy} />
            </>
          ) : <CityPicker onPick={setCity} autoFocus />}
          {error ? <Text accessibilityRole="alert" style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.warning }}>{error}</Text> : null}
        </ScrollView>
        {city ? <Button title={busy ? t('map.saving') : t('map.save')} onPress={() => void save()} disabled={busy} /> : null}
      </KeyboardAvoid>
    </Screen>
  );
}
