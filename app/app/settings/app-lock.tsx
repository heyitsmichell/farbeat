// Settings > Lock Farbeat: Face ID / passcode gate, how soon to ask, and hiding previews.
import { useState } from 'react';
import { ScrollView, Switch, Text, View } from 'react-native';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { Body, Caption, Card, H1, PressableScale, Screen } from '../../src/ui';
import { useTheme } from '../../src/theme/useTheme';
import { fonts } from '../../src/theme/tokens';
import { REQUIRE_AFTER, setHidePreviews, setRequireAfter, useHidePreviews, useLockEnabled, useRequireAfter, type RequireAfter } from '../../src/theme/appearanceStore';
import { setLockWithAuth } from '../../src/lib/appLock';
import { useT, type TKey } from '../../src/i18n';

const AFTER_KEYS: Record<RequireAfter, TKey> = { immediate: 'settings.appLock.immediate', '1m': 'settings.appLock.m1', '5m': 'settings.appLock.m5', '1h': 'settings.appLock.h1' };

export default function AppLockSettings() {
  const { c } = useTheme();
  const t = useT();
  const enabled = useLockEnabled();
  const after = useRequireAfter();
  const hide = useHidePreviews();
  const [msg, setMsg] = useState<string | null>(null);
  const toggle = async (on: boolean) => {
    setMsg(null);
    const r = await setLockWithAuth(on);
    if (!r.ok && r.reason === 'not-enrolled') setMsg(t('settings.appLock.notEnrolled'));
  };
  const track = { true: c.primary, false: c.border };
  return (
    <Screen style={{ padding: 0 }}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 32, gap: 12 }}>
        <BackRow />
        <H1>{t('settings.appLock.title')}</H1>
        <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ flex: 1 }}><Body>{t('settings.appLock.switchLabel')}</Body><Caption>{t('settings.appLock.switchHint')}</Caption></View>
          <Switch value={enabled} onValueChange={(v) => void toggle(v)} accessibilityLabel={t('settings.appLock.switchLabel')} trackColor={track} thumbColor={enabled ? c.onPrimary : c.textMuted} />
        </Card>
        {msg ? <Body style={{ color: c.warning }}>{msg}</Body> : null}
        {enabled ? (
          <>
            <Text accessibilityRole="header" style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: c.textMuted, marginTop: 8 }}>{t('settings.appLock.requireAfter')}</Text>
            <View accessibilityRole="radiogroup" style={{ backgroundColor: c.surface, borderRadius: 22, borderWidth: 1.5, borderColor: c.border, paddingHorizontal: 16, paddingVertical: 4 }}>
              {REQUIRE_AFTER.map((id, i) => {
                const on = id === after;
                return (
                  <PressableScale key={id} onPress={() => setRequireAfter(id)} haptic accessibilityRole="radio" accessibilityLabel={t(AFTER_KEYS[id])} accessibilityState={{ checked: on, selected: on }}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingVertical: 10, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: c.border }}>
                    <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: on ? c.primary : c.textMuted, backgroundColor: on ? c.primary : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                      {on ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.onPrimary }} /> : null}
                    </View>
                    <Text style={{ flex: 1, fontFamily: fonts.bold, fontSize: 16, color: c.text }}>{t(AFTER_KEYS[id])}</Text>
                  </PressableScale>
                );
              })}
            </View>
            <Caption>{t('settings.appLock.passcodeNote')}</Caption>
            <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ flex: 1 }}><Body>{t('settings.appLock.hideLabel')}</Body><Caption>{t('settings.appLock.hideHint')}</Caption></View>
              <Switch value={hide} onValueChange={setHidePreviews} accessibilityLabel={t('settings.appLock.hideLabel')} trackColor={track} thumbColor={hide ? c.onPrimary : c.textMuted} />
            </Card>
          </>
        ) : null}
      </ScrollView>
    </Screen>
  );
}
