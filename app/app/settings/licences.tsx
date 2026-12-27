import { useState } from 'react';
import { FlatList, Text, View } from 'react-native';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { Body, Card, H1, PressableScale, Screen } from '../../src/ui';
import { useT } from '../../src/i18n';
import licences from '../../src/data/licences.json';
import { fonts, spacing } from '../../src/theme/tokens';
import { useTheme } from '../../src/theme/useTheme';

type DependencyLicence = (typeof licences.dependencies)[number];

export default function Licences() {
  const { c } = useTheme();
  const t = useT();
  const [expanded, setExpanded] = useState<string | null>(null);
  const header = (
    <View style={{ gap: spacing.md, marginBottom: spacing.md }}>
      <BackRow />
      <H1>{t('settings.licences.title')}</H1>
      <Body muted>{t('settings.licences.intro', { count: licences.dependencies.length })}</Body>
      <Card quiet style={{ gap: spacing.sm }}>
        <H1 style={{ fontSize: 18, marginBottom: 0 }}>{t('map.credits.title')}</H1>
        <Body muted>{t('map.credits.body')}</Body>
      </Card>
      <Card quiet style={{ gap: spacing.sm }}>
        <H1 style={{ fontSize: 18, marginBottom: 0 }}>{t('map.credits.weatherTitle')}</H1>
        <Body muted>{t('map.credits.weatherBody')}</Body>
      </Card>
      <Card quiet style={{ gap: spacing.sm }}>
        <H1 style={{ fontSize: 18, marginBottom: 0 }}>{t('settings.licences.enable')}</H1>
        <Body muted>{t('settings.licences.enableCredit')}</Body>
      </Card>
      <Card quiet style={{ gap: spacing.sm }}>
        <H1 style={{ fontSize: 18, marginBottom: 0 }}>{t('settings.licences.scowl')}</H1>
        <Text selectable style={{ color: c.text, fontFamily: fonts.medium, fontSize: 12, lineHeight: 18 }}>{licences.scowlNotice}</Text>
      </Card>
      <H1 style={{ fontSize: 20, marginBottom: 0 }}>{t('settings.licences.dependencies')}</H1>
    </View>
  );
  return (
    <Screen style={{ padding: 0 }}>
      <FlatList<DependencyLicence>
        data={licences.dependencies}
        keyExtractor={(item) => `${item.name}@${item.version}`}
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 32 }}
        ListHeaderComponent={header}
        renderItem={({ item }) => {
          const key = `${item.name}@${item.version}`;
          const isExpanded = expanded === key;
          return (
            <Card quiet style={{ gap: spacing.sm, marginBottom: spacing.sm }}>
              <PressableScale
                onPress={() => setExpanded(isExpanded ? null : key)}
                accessibilityRole="button"
                accessibilityLabel={`${item.name}, ${item.version}, ${item.license}`}
                accessibilityState={{ selected: isExpanded }}
                style={{ minHeight: 44, justifyContent: 'center' }}
              >
                <Text style={{ color: c.text, fontFamily: fonts.bold, fontSize: 15 }}>{item.name}</Text>
                <Text style={{ color: c.textMuted, fontFamily: fonts.medium, fontSize: 12, marginTop: 2 }}>
                  {t('settings.licences.packageMeta', { version: item.version, license: item.license })}
                </Text>
              </PressableScale>
              {isExpanded ? (
                <Text selectable style={{ color: c.text, fontFamily: fonts.medium, fontSize: 12, lineHeight: 18 }}>
                  {item.licenseText ?? t('settings.licences.licenseTextUnavailable')}
                </Text>
              ) : null}
            </Card>
          );
        }}
      />
    </Screen>
  );
}
