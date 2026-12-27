// "Your city (optional)" at About you. Only shown when the map is open for everyone; the pick stays on the phone until pairing.
import { useState } from 'react';
import { Keyboard, Text, View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';
import { useT } from '../i18n';
import { useAuth } from '../lib/AppProvider';
import { cityArg, type CityHit } from '../lib/cities';
import { clearPendingCity, keepPendingCity, readPendingCity } from '../lib/pendingCity';
import { useMapOpenForAll } from '../lib/pendingCityHooks';
import { useTheme } from '../theme/useTheme';
import { fonts, radii, spacing } from '../theme/tokens';
import { Body, Caption, PressableScale } from '../ui';
import { CitySheet } from './map/CitySheet';

export function CityRow() {
  const t = useT();
  const { c } = useTheme();
  const userId = useAuth().session?.user.id ?? '';
  const open = useMapOpenForAll();
  const [city, setCity] = useState(() => readPendingCity(userId));
  const [picking, setPicking] = useState(false);
  if (!open || !userId) return null;
  const pick = (hit: CityHit) => { const next = cityArg(hit); keepPendingCity(userId, next); setCity(next); setPicking(false); };
  const clear = () => { clearPendingCity(userId); setCity(null); setPicking(false); };
  // Keyboard.dismiss below: a field left focused gets focus back when the sheet closes and scrolls the pick away (QA-P2-310).
  const name = city?.label ?? t('onboarding.city.choose');
  return (
    <View style={{ gap: spacing.sm }}>
      <Body>{t('onboarding.city.heading')}</Body>
      <PressableScale onPress={() => { Keyboard.dismiss(); setPicking(true); }} accessibilityLabel={`${name}. ${t('onboarding.city.note')}`}
        style={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderRadius: radii.md, borderWidth: 1.5, borderColor: c.border, backgroundColor: c.surface, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }}>
        <View style={{ flex: 1 }}>
          <Text maxFontSizeMultiplier={2} style={{ fontFamily: fonts.semibold, fontSize: 16, color: c.text }}>{name}</Text>
          <Caption>{t('onboarding.city.note')}</Caption>
        </View>
        <ChevronRight size={20} color={c.text} />
      </PressableScale>
      <CitySheet visible={picking} title={t('onboarding.city.sheet')} onPick={pick} onClose={() => setPicking(false)}
        onClear={city ? clear : undefined} clearLabel={t('onboarding.city.remove')} />
    </View>
  );
}
