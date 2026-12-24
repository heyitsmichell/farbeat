// Small parts of "Our world": the Map / List switch, month picker, city search, and the message with Undo.
import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Platform, Pressable, Switch, Text, TextInput, View } from 'react-native';
import { ChevronDown, ChevronUp, Search } from 'lucide-react-native';
import { useT } from '../../i18n';
import { searchCities, type CityHit } from '../../lib/cities';
import { useCities } from '../../lib/cityFile';
import { friendlyError } from '../../lib/errors';
import { restorePlace, useRefreshMap } from '../../lib/mapApi';
import { showMapToast, toastReplaced, useMapToast } from '../../lib/mapStore';
import { monthOnly, monthText, shiftMonth, thisMonth } from '../../lib/mapLogic';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii, spacing } from '../../theme/tokens';
import { Body, Caption, PressableScale } from '../../ui';
import { CheckIcon, CloseIcon } from '../icons';
import { InlineError } from '../InlineError';

/** One choice out of a few, side by side; under each other when the letters are very large. */
export function Choices<T extends string>({ options, value, onChange, stack, hug, label }: { options: { key: T; label: string }[]; value: T; onChange: (v: T) => void; stack?: boolean; /** Only as wide as its words. */ hug?: boolean; label?: string }) {
  const { c } = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ flexDirection: stack ? 'column' : 'row', gap: 4, padding: 4, borderRadius: stack ? radii.md : radii.pill, backgroundColor: c.surface, borderWidth: 1.5, borderColor: c.border }}>
      {options.map((o) => {
        const on = o.key === value;
        return (
          <PressableScale key={o.key} onPress={() => onChange(o.key)} accessibilityRole="radio" accessibilityLabel={o.label} accessibilityState={{ selected: on, checked: on }} containerStyle={hug ? undefined : { flexGrow: 1 }}
            style={{ minHeight: 44, paddingHorizontal: spacing.lg, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.blushTint : 'transparent' }}>
            <Text maxFontSizeMultiplier={1.8} style={{ fontFamily: fonts.bold, fontSize: 15, color: on ? c.onBlush : c.text }}>{o.label}</Text>
          </PressableScale>
        );
      })}
    </View>
  );
}

export function SwitchRow({ label, hint, value, onChange, disabled }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 52 }}>
      <View style={{ flex: 1 }}><Body>{label}</Body>{hint ? <Caption>{hint}</Caption> : null}</View>
      <Switch value={value} onValueChange={onChange} disabled={disabled} accessibilityLabel={label} accessibilityHint={hint} trackColor={{ true: c.primary, false: c.border }} thumbColor={value ? c.onPrimary : c.textMuted} />
    </View>
  );
}

function Step({ name, value, onStep }: { name: string; value: string; onStep: (by: 1 | -1) => void }) {
  const t = useT();
  const { c } = useTheme();
  const button = (by: 1 | -1) => (
    <Pressable onPress={() => onStep(by)} accessibilityRole="button" accessibilityLabel={t(by === 1 ? 'map.place.later' : 'map.place.earlier', { what: name.toLowerCase() })}
      style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c.glow, alignItems: 'center', justifyContent: 'center' }}>
      {by === 1 ? <ChevronUp size={22} color={c.link} /> : <ChevronDown size={22} color={c.link} />}
    </Pressable>
  );
  return (
    <View accessible accessibilityRole="adjustable" accessibilityLabel={name} accessibilityValue={{ text: value }} accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => onStep(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
      style={{ flex: 1, alignItems: 'center', gap: spacing.xs, backgroundColor: c.surfaceAlt, borderRadius: radii.md, padding: spacing.sm }}>
      {button(1)}
      <Text maxFontSizeMultiplier={1.4} style={{ fontFamily: fonts.bold, fontSize: 18, color: c.text }}>{value}</Text>
      {button(-1)}
    </View>
  );
}
/** A month and a year, or nothing at all. */
export function MonthPick({ month, onChange }: { month: string | null; onChange: (m: string | null) => void }) {
  const t = useT();
  const { c } = useTheme();
  if (!month) {
    return (
      <PressableScale onPress={() => onChange(thisMonth())} accessibilityLabel={t('map.place.addMonth')} style={{ minHeight: 48, borderRadius: radii.input, borderWidth: 1.5, borderColor: c.edgeRose, backgroundColor: c.surface, justifyContent: 'center', paddingHorizontal: 14 }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.link }}>{t('map.place.addMonth')}</Text>
      </PressableScale>
    );
  }
  return (
    <View style={{ gap: spacing.xs }}>
      <View accessibilityLabel={monthText(month) ?? undefined} style={{ flexDirection: 'row', gap: spacing.sm }}>
        <Step name={t('map.place.month')} value={monthOnly(month)} onStep={(by) => onChange(shiftMonth(month, by))} />
        <Step name={t('map.place.year')} value={month.slice(0, 4)} onStep={(by) => onChange(shiftMonth(month, by * 12))} />
      </View>
      <TextButton title={t('map.place.noMonth')} onPress={() => onChange(null)} />
    </View>
  );
}

export function TextButton({ title, onPress, disabled }: { title: string; onPress: () => void; disabled?: boolean }) {
  const { c } = useTheme();
  return (
    <PressableScale onPress={onPress} disabled={disabled} accessibilityLabel={title} style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: radii.pill, opacity: disabled ? 0.5 : 1 }}>
      <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.link, textAlign: 'center' }}>{title}</Text>
    </PressableScale>
  );
}

/** Search the city list on the phone. Nothing typed here leaves it. */
export function CityPicker({ onPick, autoFocus, disabled }: { onPick: (city: CityHit) => void; autoFocus?: boolean; disabled?: boolean }) {
  const t = useT();
  const { c } = useTheme();
  const { list, failed, retry } = useCities();
  const [text, setText] = useState('');
  const query = useDeferredValue(text);
  const hits = useMemo(() => (list ? searchCities(list, query) : []), [list, query]);
  const none = !!list && query === text && query.trim().length >= 2 && !hits.length;
  useEffect(() => { if (none) AccessibilityInfo.announceForAccessibility(t('map.search.none')); }, [none, t]);
  return (
    <View style={{ gap: spacing.sm }}>
      <View style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderRadius: radii.pill, borderWidth: 1.5, borderColor: c.edgeRose, backgroundColor: c.surface, paddingLeft: spacing.lg, paddingRight: 4 }}>
        <Search size={20} color={c.textMuted} />
        <TextInput value={text} onChangeText={(v) => setText(v.slice(0, 80))} autoFocus={autoFocus} editable={!disabled} autoCorrect={false} autoCapitalize="words" returnKeyType="search" maxFontSizeMultiplier={1.8}
          accessibilityLabel={t('map.search.label')} placeholder={t('map.search.placeholder')} placeholderTextColor={c.textMuted} style={{ flex: 1, minHeight: 48, color: c.text, fontFamily: fonts.medium, fontSize: 16 }} />
        {text ? <Pressable onPress={() => setText('')} accessibilityRole="button" accessibilityLabel={t('map.search.clear')} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><CloseIcon size={18} color={c.textMuted} /></Pressable> : null}
      </View>
      {failed ? <InlineError message={t('map.search.broken')} onRetry={retry} /> : null}
      {!list && !failed && text ? <ActivityIndicator color={c.primary} accessibilityLabel={t('map.search.loading')} /> : null}
      {none ? <Body muted>{t('map.search.none')}</Body> : null}
      {hits.map((h) => (
        <PressableScale key={h.id} onPress={() => onPick(h)} disabled={disabled} accessibilityLabel={h.region ? `${h.label}, ${h.region}` : h.label}
          style={{ minHeight: 56, borderRadius: radii.md, borderWidth: 1.5, borderColor: c.border, backgroundColor: c.surface, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, justifyContent: 'center' }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.text }}>{h.label}</Text>
          {h.region ? <Caption>{h.region}</Caption> : null}
        </PressableScale>
      ))}
    </View>
  );
}

const TOAST_MS = 10_000;
/** "Rome is off your map. Undo", just above the button at the bottom of the screen. */
export function MapToastBar() {
  const t = useT();
  const { c } = useTheme();
  const toast = useMapToast();
  const refresh = useRefreshMap();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!toast) return;
    AccessibilityInfo.announceForAccessibility(toast.text);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let gone = false;
    const start = (ms: number) => { if (!gone) timer = setTimeout(() => showMapToast(null), ms); };
    // Android lets people ask for more time to act; iOS has no such setting
    if (Platform.OS === 'android') AccessibilityInfo.getRecommendedTimeoutMillis(TOAST_MS).then(start, () => start(TOAST_MS));
    else start(TOAST_MS);
    return () => { gone = true; clearTimeout(timer); };
  }, [toast]);
  useEffect(() => () => showMapToast(null), []);
  if (!toast) return null;
  const undo = async () => {
    if (!toast.undo || busy) return;
    const { placeId, city } = toast.undo;
    setBusy(true);
    try {
      await restorePlace(placeId);
      if (!toastReplaced(toast.id)) showMapToast({ text: t('map.toast.on', { city }) });
      await refresh();
    } catch (e) {
      // still possible until the nightly clean-up, so keep the button
      if (!toastReplaced(toast.id)) showMapToast({ text: e instanceof Error && e.message ? friendlyError(e) : t('map.toast.undoFailed'), undo: toast.undo });
    } finally { setBusy(false); }
  };
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: 72, alignItems: 'center' }}>
      <View style={{ maxWidth: 560, minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingLeft: spacing.lg, paddingRight: toast.undo ? spacing.xs : spacing.lg, borderRadius: radii.xl, backgroundColor: c.blushTint, borderWidth: 1.5, borderColor: c.edgeRose }}>
        {toast.undo ? null : <CheckIcon size={18} color={c.onBlush} strokeWidth={2.6} />}
        <Text style={{ flexShrink: 1, fontFamily: fonts.bold, fontSize: 15, color: c.onBlush, paddingVertical: spacing.sm }}>{toast.text}</Text>
        {toast.undo ? <TextButton title={t('map.toast.undo')} onPress={() => void undo()} disabled={busy} /> : null}
      </View>
    </View>
  );
}
