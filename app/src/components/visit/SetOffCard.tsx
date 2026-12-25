// "Sets off" in Plan a visit: one row per traveller, each shown in that person's home time.
import { Text, View, useWindowDimensions } from 'react-native';
import { LABEL_MAX_SCALE, Card, PressableScale } from '../../ui';
import { useT } from '../../i18n';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii, spacing } from '../../theme/tokens';
import { placeFromTz } from '../../lib/place';
import { instantToZoned, travellers, type SetOffWho, type SetOffs, type Traveler } from '../../lib/visitLogic';
import { dayText, timeText } from './format';

export function SetOffCard({ who, setOff, partner, homeZone, use24, onOpen }: {
  who: Traveler; setOff: SetOffs; partner: string | null; homeZone: (w: SetOffWho) => string; use24: boolean; onOpen: (w: SetOffWho) => void;
}) {
  const { c } = useTheme();
  const t = useT();
  const wide = useWindowDimensions().fontScale >= 1.35;

  const labelFor = (w: SetOffWho) => {
    const city = placeFromTz(homeZone(w));
    if (w === 'me') return city ? t('distance.setOffMe', { city }) : t('distance.setOffMeNoCity');
    if (partner) return city ? t('distance.setOffName', { name: partner, city }) : t('distance.setOffNameNoCity', { name: partner });
    return city ? t('distance.setOffThey', { city }) : t('distance.setOffTheyNoCity');
  };

  return (
    <Card>
      {travellers(who).map((w) => {
        const label = labelFor(w);
        const at = setOff[w];
        const parts = at ? instantToZoned(new Date(at), homeZone(w)) : null;
        const value = parts ? `${dayText(parts)}, ${timeText(parts, use24)}` : null;
        const action = value ? t('dates.change') : t('distance.setOffAdd');
        return (
          <PressableScale key={w} onPress={() => onOpen(w)} accessibilityLabel={[label, value, action].filter(Boolean).join(', ')} style={{ minHeight: 48, marginBottom: spacing.sm }}>
            <Text maxFontSizeMultiplier={LABEL_MAX_SCALE} style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 0.5, color: c.textMuted, marginBottom: spacing.sm }}>{label.toUpperCase()}</Text>
            <View style={{ flexDirection: wide ? 'column' : 'row', alignItems: wide ? 'flex-start' : 'center', justifyContent: wide ? 'center' : 'space-between', gap: spacing.sm, borderWidth: 2, borderColor: c.edgeButton, borderRadius: radii.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, minHeight: 48 }}>
              {value ? <Text style={{ flexShrink: 1, fontFamily: fonts.semibold, fontSize: 16, color: c.text }}>{value}</Text> : null}
              <Text style={{ fontFamily: fonts.bold, fontSize: value ? 14 : 16, color: c.link }}>{action}</Text>
            </View>
          </PressableScale>
        );
      })}
      <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: c.textMuted }}>{t('distance.setOffHint')}</Text>
    </Card>
  );
}
