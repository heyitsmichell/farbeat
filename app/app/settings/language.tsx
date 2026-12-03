// Settings > Language: "Match my phone" or a fixed language. English only for now; more are on the way.
import { ScrollView, Text, View } from 'react-native';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { Caption, H1, PressableScale, Screen } from '../../src/ui';
import { useTheme } from '../../src/theme/useTheme';
import { fonts } from '../../src/theme/tokens';
import { setLanguagePref, useLanguagePref, type LanguagePref } from '../../src/theme/appearanceStore';
import { detectedLanguage, languageName, useT, type TKey } from '../../src/i18n';

export default function LanguageSettings() {
  const { c } = useTheme();
  const t = useT();
  const pref = useLanguagePref();
  const detected = languageName(detectedLanguage());
  const options: { id: LanguagePref; name: TKey; sub?: string }[] = [
    { id: 'system', name: 'settings.language.match', sub: t('settings.language.matchSub', { name: detected }) },
    { id: 'en', name: 'settings.language.english' },
  ];
  return (
    <Screen style={{ padding: 0 }}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 32 }}>
        <BackRow />
        <H1>{t('settings.language.title')}</H1>
        <View accessibilityRole="radiogroup" accessibilityLabel={t('settings.language.group')} style={{ backgroundColor: c.surface, borderRadius: 22, borderWidth: 1.5, borderColor: c.border, paddingHorizontal: 16, paddingVertical: 4 }}>
          {options.map((o, i) => {
            const on = o.id === pref;
            const name = t(o.name);
            return (
              <PressableScale key={o.id} onPress={() => setLanguagePref(o.id)} haptic accessibilityRole="radio" accessibilityLabel={o.sub ? t('settings.appearance.nameSub', { name, sub: o.sub }) : name} accessibilityState={{ checked: on, selected: on }}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 12, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: c.border }}>
                <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: on ? c.primary : c.textMuted, backgroundColor: on ? c.primary : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                  {on ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.onPrimary }} /> : null}
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.text }}>{name}</Text>
                  {o.sub ? <Text style={{ fontFamily: fonts.medium, fontSize: 13, lineHeight: 18, color: c.textMuted }}>{o.sub}</Text> : null}
                </View>
              </PressableScale>
            );
          })}
        </View>
        <Caption style={{ marginTop: 8 }}>{t('settings.language.more')}</Caption>
      </ScrollView>
    </Screen>
  );
}
