// Settings > Appearance: which look, the time format (Match phone / Light / Dusk / Midnight), the bedtime look and "Calmer at night". Saved to your account, so it comes back after a reinstall.
import { ScrollView, Switch, Text, View, useWindowDimensions } from 'react-native';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { Caption, H1, NO_BREAK, PressableScale, Screen } from '../../src/ui';
import { useTheme } from '../../src/theme/useTheme';
import { setBedtimePref, useBedtimePref } from '../../src/theme/bedtimeStore';
import { setCalmPref, setLookPref, setWidgetThemePref, useCalmPref, useLookPref, useWidgetThemePref, type WidgetTheme } from '../../src/theme/appearanceStore';
import type { LookPref } from '../../src/theme/look';
import { fonts } from '../../src/theme/tokens';
import { formatClockMinutes, phoneUses24h, setClockPref, useClockPref, type ClockPref, useUses24h } from '../../src/lib/clockFormat';
import { useMyCouple } from '../../src/lib/AppProvider';
import { useMyProfile } from '../../src/lib/phase2Hooks';
import { parseClock } from '../../src/lib/time';
import { savePrefs } from '../../src/lib/prefsSync';
import { useT, type TKey } from '../../src/i18n';
import { useHideGameTally, useSetHideGameTally } from '../../src/lib/gamesHooks';

type Swatch = { bg: string; sky: string[]; a: string; b: string; edgeA: string; edgeB: string };
const LIGHT: Swatch = { bg: '#FFF7F1', sky: ['#CFE6FF', '#FDE3E9'], a: '#FFE7A8', b: '#DCCBFF', edgeA: 'transparent', edgeB: 'transparent' };
const DUSK: Swatch = { bg: '#221A2E', sky: ['#3B2F5C', '#5A3B58'], a: '#4E4030', b: '#43386A', edgeA: 'transparent', edgeB: 'transparent' };
const MID: Swatch = { bg: '#000000', sky: ['#0B0812', '#1E1530'], a: '#000000', b: '#000000', edgeA: '#5A4A2A', edgeB: '#4A3F7A' };

const LOOKS: { id: LookPref; nameKey: TKey; subKey: TKey; left: Swatch; right?: Swatch }[] = [
  { id: 'system', nameKey: 'settings.appearance.looks.system.name', subKey: 'settings.appearance.looks.system.sub', left: LIGHT, right: DUSK },
  { id: 'light', nameKey: 'settings.appearance.looks.light.name', subKey: 'settings.appearance.looks.light.sub', left: LIGHT },
  { id: 'dusk', nameKey: 'settings.appearance.looks.dusk.name', subKey: 'settings.appearance.looks.dusk.sub', left: DUSK },
  { id: 'midnight', nameKey: 'settings.appearance.looks.midnight.name', subKey: 'settings.appearance.looks.midnight.sub', left: MID },
];

function Preview({ left, right }: { left: Swatch; right?: Swatch }) {
  const half = (s: Swatch, flex: number) => (
    <View style={{ flex, backgroundColor: s.bg, padding: 8 }}>
      <View style={{ height: 44, borderRadius: 10, backgroundColor: s.sky[0], opacity: 0.95 }}>
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 22, borderBottomLeftRadius: 10, borderBottomRightRadius: 10, backgroundColor: s.sky[1], opacity: 0.8 }} />
      </View>
      <View style={{ flexDirection: 'row', gap: 5, marginTop: 6 }}>
        <View style={{ flex: 1, height: 22, borderRadius: 7, backgroundColor: s.a, borderWidth: 1.5, borderColor: s.edgeA }} />
        <View style={{ flex: 1, height: 22, borderRadius: 7, backgroundColor: s.b, borderWidth: 1.5, borderColor: s.edgeB }} />
      </View>
    </View>
  );
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ height: 112, borderRadius: 14, overflow: 'hidden', flexDirection: 'row' }}>
      {half(left, 1)}{right ? half(right, 1) : null}
      <View style={{ position: 'absolute', right: 10, bottom: 8, width: 22, height: 22, borderRadius: 11, backgroundColor: left === MID ? '#000000' : '#C2456A', borderWidth: left === MID ? 2.5 : 0, borderColor: '#C2456A' }} />
    </View>
  );
}

const CLOCKS: { id: ClockPref; nameKey: TKey; sub: (phone24: boolean) => TKey }[] = [
  { id: 'phone', nameKey: 'settings.appearance.timeFormat.phone.name', sub: (p) => (p ? 'settings.appearance.timeFormat.phone.sub24' : 'settings.appearance.timeFormat.phone.sub12') },
  { id: '12h', nameKey: 'settings.appearance.timeFormat.h12.name', sub: () => 'settings.appearance.timeFormat.h12.sub' },
  { id: '24h', nameKey: 'settings.appearance.timeFormat.h24.name', sub: () => 'settings.appearance.timeFormat.h24.sub' },
];

const WIDGET_THEMES: { id: WidgetTheme; nameKey: TKey; subKey: TKey }[] = [
  { id: 'sky', nameKey: 'settings.appearance.widget.sky.name', subKey: 'settings.appearance.widget.sky.sub' },
  { id: 'system', nameKey: 'settings.appearance.widget.system.name', subKey: 'settings.appearance.widget.system.sub' },
  { id: 'light', nameKey: 'settings.appearance.widget.light.name', subKey: 'settings.appearance.widget.light.sub' },
];

function SwitchRow({ label, hint, value, onChange }: { label: string; hint: string; value: boolean; onChange: (v: boolean) => void }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, paddingHorizontal: 16, borderRadius: 22, backgroundColor: c.surface, borderWidth: 1.5, borderColor: c.border }}>
      <View style={{ flex: 1 }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{label}</Text>
        <Text style={{ fontFamily: fonts.medium, fontSize: 13, lineHeight: 18, color: c.textMuted }}>{hint}</Text>
      </View>
      <Switch value={value} onValueChange={onChange} accessibilityLabel={label} trackColor={{ true: c.primary, false: c.border }} thumbColor={value ? c.onPrimary : c.textMuted} />
    </View>
  );
}

export default function Appearance() {
  const { c } = useTheme();
  const t = useT();
  const look = useLookPref();
  const bed = useBedtimePref();
  const calm = useCalmPref();
  const hideGameTally = useHideGameTally();
  const saveGameTallyPref = useSetHideGameTally();
  const clock = useClockPref();
  const wtheme = useWidgetThemePref();
  const phone24 = phoneUses24h();
  const { data: pair } = useMyCouple();
  const { data: profile } = useMyProfile();
  const use24 = useUses24h();
  const sleepWindow = profile?.sleep_start && profile?.sleep_end ? t('settings.appearance.bedtime.window', { from: formatClockMinutes(parseClock(profile.sleep_start), use24), to: formatClockMinutes(parseClock(profile.sleep_end), use24) }) : '';
  const name = pair?.partner?.display_name ?? t('settings.appearance.timeFormat.fallbackName');
  const skyName = pair?.partner?.display_name ?? t('settings.appearance.widget.sky.fallbackName');
  // Large text: one full-width column so tile titles never break mid-word (RT-iOS-05).
  const oneCol = useWindowDimensions().fontScale >= 1.35;
  return (
    <Screen style={{ padding: 0 }}>
      {/* Scrolls: the Time format group sits below the fold on most phones (QA-O34). */}
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 32 }}>
      <BackRow />
      <H1>{t('settings.appearance.title')}</H1>
      <View accessibilityRole="radiogroup" accessibilityLabel={t('settings.appearance.lookGroup')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
        {LOOKS.map((l) => {
          const on = l.id === look;
          const lname = t(l.nameKey);
          const lsub = t(l.subKey);
          return (
            <PressableScale key={l.id} onPress={() => { setLookPref(l.id); savePrefs({ look: l.id }); }} haptic accessibilityRole="radio" accessibilityLabel={t('settings.appearance.nameSub', { name: lname, sub: lsub })} accessibilityState={{ checked: on, selected: on }} containerStyle={oneCol ? { width: '100%' } : { width: '47.5%', flexGrow: 1 }}
              style={{ gap: 6, padding: 10, borderRadius: 22, backgroundColor: c.surface, borderWidth: 3, borderColor: on ? c.primary : c.border }}>
              <Preview left={l.left} right={l.right} />
              <Text {...NO_BREAK} style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{lname}</Text>
              <Text {...NO_BREAK} style={{ fontFamily: fonts.medium, fontSize: 12, lineHeight: 16, color: c.textMuted }}>{lsub}</Text>
            </PressableScale>
          );
        })}
      </View>
      <View style={{ gap: 12 }}>
        <SwitchRow label={t('settings.appearance.bedtime.label')} hint={t('settings.appearance.bedtime.hint', { window: sleepWindow })} value={bed} onChange={(v) => { setBedtimePref(v); savePrefs({ bedtime_look: v }); }} />
        <SwitchRow label={t('settings.appearance.calm.label')} hint={t('settings.appearance.calm.hint')} value={calm} onChange={(v) => { setCalmPref(v); savePrefs({ calm: v }); }} />
        <SwitchRow label={t('games.tallySetting')} hint={t('games.tallySettingHint')} value={!hideGameTally} onChange={(v) => saveGameTallyPref(!v)} />
      </View>
      {/* Figma 66:2 "Fix · Appearance, time format (QA-O32)" */}
      <Text accessibilityRole="header" style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: c.textMuted, marginTop: 20, marginBottom: 10 }}>{t('settings.appearance.timeFormat.header')}</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel={t('settings.appearance.timeFormat.group')} style={{ backgroundColor: c.surface, borderRadius: 22, borderWidth: 1.5, borderColor: c.border, paddingHorizontal: 16, paddingVertical: 4 }}>
        {CLOCKS.map((o, i) => {
          const on = o.id === clock;
          const oname = t(o.nameKey);
          const osub = t(o.sub(phone24));
          return (
            <PressableScale key={o.id} onPress={() => setClockPref(o.id)} haptic accessibilityRole="radio" accessibilityLabel={t('settings.appearance.nameSub', { name: oname, sub: osub })} accessibilityState={{ checked: on, selected: on }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 12, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: c.border }}>
              <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: on ? c.primary : c.textMuted, backgroundColor: on ? c.primary : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                {on ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.onPrimary }} /> : null}
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.text }}>{oname}</Text>
                <Text style={{ fontFamily: fonts.medium, fontSize: 13, lineHeight: 18, color: c.textMuted }}>{osub}</Text>
              </View>
            </PressableScale>
          );
        })}
      </View>
      <Caption style={{ marginTop: 8 }}>{t('settings.appearance.timeFormat.used', { name })}</Caption>
      <Text accessibilityRole="header" style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: c.textMuted, marginTop: 20, marginBottom: 10 }}>{t('settings.appearance.widget.header')}</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel={t('settings.appearance.widget.group')} style={{ backgroundColor: c.surface, borderRadius: 22, borderWidth: 1.5, borderColor: c.border, paddingHorizontal: 16, paddingVertical: 4 }}>
        {WIDGET_THEMES.map((o, i) => {
          const on = o.id === wtheme;
          const label = t(o.nameKey, { name: skyName });
          const osub = t(o.subKey);
          return (
            <PressableScale key={o.id} onPress={() => setWidgetThemePref(o.id)} haptic accessibilityRole="radio" accessibilityLabel={t('settings.appearance.nameSub', { name: label, sub: osub })} accessibilityState={{ checked: on, selected: on }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 12, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: c.border }}>
              <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: on ? c.primary : c.textMuted, backgroundColor: on ? c.primary : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                {on ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.onPrimary }} /> : null}
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.text }}>{label}</Text>
                <Text style={{ fontFamily: fonts.medium, fontSize: 13, lineHeight: 18, color: c.textMuted }}>{osub}</Text>
              </View>
            </PressableScale>
          );
        })}
      </View>
      <Caption style={{ textAlign: 'center', marginTop: 24 }}>{t('settings.appearance.theirOwn', { name })}</Caption>
      </ScrollView>
    </Screen>
  );
}
