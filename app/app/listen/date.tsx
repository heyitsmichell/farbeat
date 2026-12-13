import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { ChevronDown, ChevronUp } from 'lucide-react-native';
import { useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { useProGate } from '../../src/components/ProMomentSheet';
import { TwoPane } from '../../src/components/TwoPane';
import { useMyCouple } from '../../src/lib/AppProvider';
import { useMyProfile } from '../../src/lib/phase2Hooks';
import { clearListenDate, setListenDate } from '../../src/lib/listenApi';
import { useListenDate } from '../../src/lib/listenHooks';
import type { ListenDate as ListenDateRecord } from '../../src/lib/listen';
import { callWindow, isInsideCallWindow } from '../../src/lib/callWindow';
import { formatClockAt, formatClockMinutes, useUses24h } from '../../src/lib/clockFormat';
import { friendlyError } from '../../src/lib/errors';
import { listenDateInputForPreview, nextWeeklyOccurrence, schedulePartsInZone } from '../../src/lib/listenDateTime';
import { setMeridiem, stepHour, stepMinute, toParts, type Meridiem } from '../../src/lib/timePicker';
import { Body, Button, Card, H1, LoadingSkeleton, PressableScale, Screen } from '../../src/ui';
import { useT } from '../../src/i18n';
import { haptics } from '../../src/theme/haptics';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii, spacing } from '../../src/theme/tokens';

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
const pad = (n: number) => String(n).padStart(2, '0');

function Stepper({ label, value, upLabel, downLabel, onStep, disabled }: { label: string; value: string; upLabel: string; downLabel: string; onStep: (direction: 1 | -1) => void; disabled?: boolean }) {
  const { c } = useTheme();
  return (
    <View accessible accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ text: value }}
      accessibilityState={{ disabled }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(event) => { if (!disabled) onStep(event.nativeEvent.actionName === 'increment' ? 1 : -1); }}
      style={{ alignItems: 'center', gap: spacing.xs, backgroundColor: c.surfaceAlt, borderRadius: radii.md, paddingVertical: spacing.sm, paddingHorizontal: spacing.md, minWidth: 84 }}>
      <Text style={{ fontFamily: fonts.bold, fontSize: 11, letterSpacing: 1, color: c.textMuted }}>{label}</Text>
      <PressableScale onPress={() => onStep(1)} accessibilityRole="button" accessibilityLabel={upLabel} disabled={disabled}
        style={{ width: 44, height: 40, borderRadius: radii.md, backgroundColor: c.glow, alignItems: 'center', justifyContent: 'center' }}>
        <ChevronUp size={22} color={c.link} />
      </PressableScale>
      <Text style={{ fontFamily: fonts.bold, fontSize: 22, color: c.text }}>{value}</Text>
      <PressableScale onPress={() => onStep(-1)} accessibilityRole="button" accessibilityLabel={downLabel} disabled={disabled}
        style={{ width: 44, height: 40, borderRadius: radii.md, backgroundColor: c.glow, alignItems: 'center', justifyContent: 'center' }}>
        <ChevronDown size={22} color={c.link} />
      </PressableScale>
    </View>
  );
}

export default function ListenDate() {
  const { c } = useTheme();
  const t = useT();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { data: pair } = useMyCouple();
  const { data: me, isLoading: profileLoading, isError: profileFailed } = useMyProfile();
  const [focused, setFocused] = useState(true);
  useFocusEffect(useCallback(() => { setFocused(true); return () => setFocused(false); }, []));
  const dateQuery = useListenDate(focused ? 15_000 : undefined);
  const dateReadFailed = dateQuery.isError;
  const { isLoading } = dateQuery;
  const gate = useProGate();
  const use24 = useUses24h();
  const partnerName = pair?.partner?.display_name?.trim() || null;
  const myZone = me?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const partnerZone = pair?.partner?.timezone || 'UTC';
  const [weekday, setWeekday] = useState(() => new Date().getDay());
  const [minutes, setMinutes] = useState(20 * 60);
  const [dateEdited, setDateEdited] = useState(false);
  const [draftMinutes, setDraftMinutes] = useState(20 * 60);
  const [timePickerOpen, setTimePickerOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmedDate, setConfirmedDate] = useState<ListenDateRecord | null | undefined>(undefined);
  const lastSyncedDate = useRef<string | null>(null);
  const savedDate = confirmedDate !== undefined ? confirmedDate : dateReadFailed ? undefined : dateQuery.data;
  const controlsDisabled = busy || isLoading || dateReadFailed || profileLoading || profileFailed || !me?.timezone;

  useEffect(() => {
    if (savedDate === undefined || isLoading || profileLoading || dateEdited || timePickerOpen) return;
    const savedDateKey = `${savedDate?.next_at ?? 'none'}|${myZone}`;
    if (lastSyncedDate.current === savedDateKey) return;
    lastSyncedDate.current = savedDateKey;
    if (!savedDate) {
      setWeekday(schedulePartsInZone(new Date(), myZone).weekday);
      setMinutes(20 * 60);
      setDraftMinutes(20 * 60);
      return;
    }
    const local = schedulePartsInZone(new Date(savedDate.next_at), myZone);
    setWeekday(local.weekday);
    setMinutes(local.minutes);
    setDraftMinutes(local.minutes);
  }, [savedDate, isLoading, profileLoading, dateEdited, timePickerOpen, myZone]);

  const overlap = useMemo(() => callWindow(
    new Date(),
    { tz: myZone, sleepStart: me?.sleep_start, sleepEnd: me?.sleep_end },
    { tz: partnerZone, sleepStart: pair?.partner?.sleep_start, sleepEnd: pair?.partner?.sleep_end },
  ), [myZone, me?.sleep_start, me?.sleep_end, partnerZone, pair?.partner?.sleep_start, pair?.partner?.sleep_end]);
  const savedLocal = savedDate ? schedulePartsInZone(new Date(savedDate.next_at), myZone) : null;
  const scheduledAt = !dateEdited && savedDate
    ? new Date(savedDate.next_at)
    : nextWeeklyOccurrence(weekday, minutes, myZone);
  const previewParts = schedulePartsInZone(scheduledAt, myZone);
  const dstAdjusted = dateEdited && (previewParts.weekday !== weekday || previewParts.minutes !== minutes);
  const draftParts = toParts(draftMinutes, use24);
  const weekdayLabel = (index: number) => t(`listen.date.weekdays.${WEEKDAYS[index] ?? 'sun'}`);
  const formattedTime = formatClockMinutes(minutes, use24);
  const timeForBoth = t('listen.date.timeForBoth', {
    mine: formatClockAt(scheduledAt, myZone, use24),
    theirs: formatClockAt(scheduledAt, partnerZone, use24),
    name: partnerName || t('listen.date.partnerThem'),
  });
  const overlapCopy = overlap.best
    ? t('listen.date.goodTime')
    : t('listen.date.noOverlap');
  const chosenInside = isInsideCallWindow(
    scheduledAt,
    { tz: myZone, sleepStart: me?.sleep_start, sleepEnd: me?.sleep_end },
    { tz: partnerZone, sleepStart: pair?.partner?.sleep_start, sleepEnd: pair?.partner?.sleep_end },
  );
  const chosenCopy = chosenInside ? t('listen.date.goodTime') : t('listen.date.outsideGoodTime');

  const refreshDate = async () => {
    const result = await dateQuery.refetch();
    if (result.isError) throw result.error;
  };

  const retryRead = async () => {
    if (busy) return;
    setBusy(true);
    const hasConfirmedWrite = confirmedDate !== undefined;
    if (!hasConfirmedWrite) setError(null);
    try {
      await refreshDate();
      setConfirmedDate(undefined);
      lastSyncedDate.current = null;
      setDateEdited(false);
      setError(null);
    } catch (reason) {
      if (!hasConfirmedWrite) setError(friendlyError(reason));
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (busy || isLoading || dateReadFailed || profileLoading || profileFailed || !me?.timezone || !gate.check('listen_date')) return;
    setBusy(true);
    setError(null);
    try {
      const saved = await setListenDate(listenDateInputForPreview(previewParts));
      setConfirmedDate(saved);
      setDateEdited(false);
      haptics.vibeSent();
      try {
        await refreshDate();
        setConfirmedDate(undefined);
      } catch {
        setError(t('listen.date.savedRefreshFailed'));
      }
    } catch (reason) {
      haptics.gentleFailure();
      if (!gate.handleError(reason)) setError(friendlyError(reason));
    } finally {
      setBusy(false);
    }
  };

  const clear = async () => {
    if (busy || isLoading || dateReadFailed || profileLoading) return;
    setBusy(true);
    setError(null);
    try {
      await clearListenDate();
      setConfirmedDate(null);
      setDateEdited(false);
      haptics.vibeSent();
      try {
        await refreshDate();
        setConfirmedDate(undefined);
      } catch {
        setError(t('listen.date.clearedRefreshFailed'));
      }
    } catch (reason) {
      haptics.gentleFailure();
      if (!gate.handleError(reason)) setError(friendlyError(reason));
    } finally {
      setBusy(false);
    }
  };

  const intro = (
    <View style={{ gap: spacing.md }}>
      <H1>{t('listen.date.title')}</H1>
      <Body>{t('listen.date.body')}</Body>
      <Body muted>{t('listen.date.freeNote')}</Body>
      {dateReadFailed ? (
        <>
          <Body style={{ color: c.warning }}>{error || friendlyError(dateQuery.error)}</Body>
          <Button title={t('listen.date.retry')} variant="ghost" onPress={() => void retryRead()} disabled={busy} />
        </>
      ) : isLoading ? <LoadingSkeleton rows={1} /> : savedDate ? (
        <View style={{ padding: spacing.md, borderRadius: radii.card, backgroundColor: c.surface, gap: spacing.xs }}>
          <Body>{t('listen.date.every', { weekday: weekdayLabel(savedLocal?.weekday ?? weekday), time: formatClockMinutes(savedLocal?.minutes ?? minutes, use24) })}</Body>
        </View>
      ) : null}
      {overlap.best ? null : <Body muted>{overlapCopy}</Body>}
    </View>
  );

  const form = (
    <View style={{ gap: spacing.md }}>
      <Text accessibilityRole="header" style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 0.8, color: c.textMuted }}>{t('listen.date.dayLabel')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
        {WEEKDAYS.map((day, index) => {
          const selected = weekday === index;
          return (
            <PressableScale key={day} onPress={() => { setWeekday(index); setDateEdited(true); setError(null); }} disabled={controlsDisabled} accessibilityRole="radio"
              accessibilityLabel={t('listen.date.weekdayA11y', { weekday: weekdayLabel(index) })}
              accessibilityState={{ selected }}
              style={{ minWidth: 44, minHeight: 44, paddingHorizontal: spacing.sm, borderRadius: radii.pill, backgroundColor: selected ? c.primary : c.surface, borderWidth: 1.5, borderColor: selected ? c.primary : c.border, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: selected ? c.onPrimary : c.text }}>{t(`listen.date.shortWeekdays.${day}`)}</Text>
            </PressableScale>
          );
        })}
      </View>

      <Text accessibilityRole="header" style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 0.8, color: c.textMuted }}>{t('listen.date.timeLabel')}</Text>
      <PressableScale onPress={() => { setDraftMinutes(minutes); setTimePickerOpen(true); }} disabled={controlsDisabled} accessibilityRole="button"
        accessibilityLabel={`${timeForBoth}. ${t('listen.date.changeTime', { time: formattedTime })}`}
        style={{ borderRadius: radii.card }}>
        <Card quiet style={{ gap: spacing.xs, marginBottom: 0 }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 18, color: c.text }}>
            {t('listen.date.ourTime', { weekday: weekdayLabel(previewParts.weekday), time: formatClockAt(scheduledAt, myZone, use24) })}
          </Text>
          <Body muted>{t('listen.date.theirTime', { weekday: weekdayLabel(schedulePartsInZone(scheduledAt, partnerZone).weekday), time: formatClockAt(scheduledAt, partnerZone, use24), name: partnerName || t('listen.date.partnerThem') })}</Body>
          <View style={{ alignSelf: 'flex-start', borderRadius: radii.pill, backgroundColor: chosenInside ? c.mint : c.butterTint, paddingHorizontal: spacing.md, paddingVertical: spacing.xs }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: chosenInside ? c.onMint : c.onButter }}>{chosenCopy}</Text>
          </View>
        </Card>
      </PressableScale>
      {!profileLoading && !profileFailed && !me?.timezone ? <Body muted>{t('listen.date.needTimezone')}</Body> : null}
      {dstAdjusted ? <Body muted>{t('listen.date.dstAdjusted', { time: formatClockAt(scheduledAt, myZone, use24) })}</Body> : null}
      {error && !dateReadFailed ? <Body style={{ color: c.warning }}>{error}</Body> : null}
      {savedDate ? <Button title={busy ? t('listen.date.clearing') : t('listen.date.clear')} variant="ghost" onPress={() => void clear()} disabled={controlsDisabled} /> : null}
    </View>
  );

  return (
    <Screen>
      <BackRow />
      <View style={{ flex: 1 }}>
        {width >= 840 ? (
          <TwoPane
            left={<ScrollView contentContainerStyle={{ gap: spacing.md, paddingBottom: spacing.xl }}>{intro}</ScrollView>}
            right={<ScrollView contentContainerStyle={{ gap: spacing.md, paddingBottom: spacing.xl }}>{form}</ScrollView>}
            showRight
          />
        ) : (
          <ScrollView contentContainerStyle={{ gap: spacing.md, paddingBottom: spacing.xl }}>
            {intro}
            {form}
          </ScrollView>
        )}
      </View>
      <View style={{ paddingTop: spacing.sm }}>
        <Button title={busy ? t('listen.date.saving') : t('listen.date.save')} onPress={() => void save()} disabled={controlsDisabled} />
      </View>
      <Modal visible={timePickerOpen} transparent animationType="slide" onRequestClose={() => setTimePickerOpen(false)} statusBarTranslucent>
        <View style={{ flex: 1, justifyContent: 'flex-end' }}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('listen.date.closePicker')} onPress={() => setTimePickerOpen(false)}
            style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(40,24,30,0.45)' }} />
          <View style={{ alignItems: 'center', gap: spacing.md, backgroundColor: c.bg, borderTopLeftRadius: radii.hero, borderTopRightRadius: radii.hero, borderWidth: 1.5, borderColor: c.edgeRose, padding: spacing.lg, paddingBottom: Math.max(insets.bottom, spacing.xl) }}>
            <H1>{t('listen.date.timePickerTitle')}</H1>
            <Text accessibilityLiveRegion="polite" style={{ fontFamily: fonts.bold, fontSize: 40, color: c.text }}>{formatClockMinutes(draftMinutes, use24)}</Text>
            <View style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'center' }}>
              <Stepper label={t('listen.date.hour')} value={use24 ? pad(draftParts.hour) : String(draftParts.hour)}
                upLabel={t('listen.date.increaseHour')} downLabel={t('listen.date.decreaseHour')}
                onStep={(direction) => setDraftMinutes((value) => stepHour(value, direction, use24))} disabled={controlsDisabled} />
              <Stepper label={t('listen.date.minute')} value={pad(draftParts.minute)}
                upLabel={t('listen.date.increaseMinute')} downLabel={t('listen.date.decreaseMinute')}
                onStep={(direction) => setDraftMinutes((value) => stepMinute(value, direction))} disabled={controlsDisabled} />
              {!use24 ? (
                <View style={{ gap: spacing.xs }}>
                  {(['am', 'pm'] as const).map((meridiem: Meridiem) => {
                    const selected = draftParts.meridiem === meridiem;
                    return (
                      <PressableScale key={meridiem} onPress={() => setDraftMinutes((value) => setMeridiem(value, meridiem))} disabled={controlsDisabled}
                        accessibilityRole="radio" accessibilityLabel={t(`listen.date.meridiem.${meridiem}`)}
                        accessibilityState={{ selected }}
                        style={{ width: 60, height: 44, borderRadius: radii.md, alignItems: 'center', justifyContent: 'center', backgroundColor: selected ? c.primary : c.surfaceAlt }}>
                        <Text style={{ fontFamily: fonts.bold, color: selected ? c.onPrimary : c.text }}>{t(`listen.date.meridiem.${meridiem}`)}</Text>
                      </PressableScale>
                    );
                  })}
                </View>
              ) : null}
            </View>
            <View style={{ alignSelf: 'stretch', gap: spacing.sm }}>
              <Button title={t('listen.date.done')} onPress={() => { setMinutes(draftMinutes); setDateEdited(true); setTimePickerOpen(false); }} disabled={controlsDisabled} />
              <Button title={t('listen.date.cancel')} variant="ghost" onPress={() => setTimePickerOpen(false)} disabled={controlsDisabled} />
            </View>
          </View>
        </View>
      </Modal>
      {gate.sheet}
    </Screen>
  );
}
