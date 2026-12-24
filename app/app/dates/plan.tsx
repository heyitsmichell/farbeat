// Pick a time for a date night, move it, or cancel it. The time is chosen in my zone and shown in both.
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Bell, Clock, type LucideIcon } from 'lucide-react-native';
import { Body, Button, Card, H1, PressableScale, Screen } from '../../src/ui';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { TimePickerSheet } from '../../src/components/TimePickerSheet';
import { Sheet } from '../../src/components/visit/Sheet';
import { DateDayStrip } from '../../src/components/dates/DateDayStrip';
import { DateProSheet } from '../../src/components/dates/DateProSheet';
import { QueryNotice } from '../../src/components/dates/Loading';
import { useT } from '../../src/i18n';
import { useUses24h } from '../../src/lib/clockFormat';
import { cancelDatePlan, planDate } from '../../src/lib/datesApi';
import { bothTimes, callFit, canPlan, dateClockKept, dateKey, defaultPlanTime, planDays, planProblem, remindersFor, weekdayIndex } from '../../src/lib/dates';
import { useDateNights, useRefreshDates } from '../../src/lib/datesHooks';
import { errorCode, friendlyError } from '../../src/lib/errors';
import { useMyProfile } from '../../src/lib/phase2Hooks';
import { useIsLive } from '../../src/lib/pro';
import { useNow, usePeople } from '../../src/lib/visitHooks';
import { dayDiff, instantToZoned, zonedToInstant, type VisitParts } from '../../src/lib/visitLogic';
import { uuidv7 } from '../../src/sync/uuidv7';
import { dayText } from '../../src/components/visit/format';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii, spacing } from '../../src/theme/tokens';

const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

export default function DatePlan() {
  const { c } = useTheme();
  const t = useT();
  const router = useRouter();
  const { kit: kitParam } = useLocalSearchParams<{ kit?: string }>();
  const q = useDateNights();
  const people = usePeople();
  const { data: me } = useMyProfile();
  const { pair, zones, partner, ready } = people;
  const refresh = useRefreshDates();
  const use24 = useUses24h();
  const now = useNow();
  const live = useIsLive();

  const [picked, setPicked] = useState<VisitParts | null>(null);
  const [sheet, setSheet] = useState<'time' | 'cancel' | null>(null);
  const [asked, setAsked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const flying = useRef(false);
  const newId = useRef<string | null>(null); // one per draft, so a retried save is the same plan

  const data = q.data;
  const planned = data?.planned ?? null;
  const kit = data?.kits.find((k) => k.id === (kitParam || planned?.kit_id)) ?? null;
  // One date is planned at a time: with a plan already, this screen changes it (and may swap which date it is).
  const changing = !!planned;
  const loaded = !!data && ready;
  useEffect(() => {
    if (loaded && !picked) setPicked(planned ? instantToZoned(new Date(planned.planned_at), zones.mine) : defaultPlanTime(new Date(), zones.mine));
  }, [loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  const leave = () => { if (router.canGoBack()) router.back(); else router.replace('/dates' as never); };
  const title = t(changing ? 'dates.changeTitle' : 'dates.planTitle');

  if (!data || !picked || !kit) {
    return (
      <Screen>
        <BackRow />
        <H1>{title}</H1>
        {people.profileFailed ? <QueryNotice q={{ data: undefined, error: null, isError: true, isFetching: people.profileBusy, fetchStatus: 'idle', refetch: people.retryProfile }} />
          : data && !kit ? <Body muted>{friendlyError('NOT_FOUND')}</Body>
          : <QueryNotice q={q.isError ? q : { ...q, data: undefined }} />}
      </Screen>
    );
  }

  const at = zonedToInstant(picked, zones.mine);
  const times = bothTimes(at, zones);
  const fit = callFit(at,
    { tz: zones.mine, sleepStart: me?.sleep_start, sleepEnd: me?.sleep_end },
    { tz: zones.theirs, sleepStart: pair?.partner?.sleep_start, sleepEnd: pair?.partner?.sleep_end });
  const problem = planProblem(at, now);
  const reminders = remindersFor(at, now);
  const when = (p: VisitParts) => `${Math.abs(dayDiff(instantToZoned(now, zones.mine), p)) < 7 ? t(`listen.date.shortWeekdays.${DAY_KEYS[weekdayIndex(p)]}`) : `${dayText(p, now)},`} ${dateClockKept(p, use24)}`;
  const mine = t('dates.forYou', { time: when(times.mine) });
  const theirs = partner ? t('dates.forName', { time: when(times.theirs), name: partner }) : t('dates.forThem', { time: when(times.theirs) });
  const fitText = fit === 'good' ? t('dates.goodTime') : fit === 'youAsleep' ? t('dates.asleepYou') : partner ? t('dates.asleepName', { name: partner }) : t('dates.asleepThey');
  const free = !changing && !data.pro && data.can_plan_free && kit.playable;

  const save = async () => {
    if (flying.current) return;
    setError(null);
    if (!canPlan(data, kit) && !(planned && planned.kit_id === kit.id)) { setAsked(true); return; }
    if (planProblem(at, new Date())) return; // the line above the button already says why
    flying.current = true; setBusy(true);
    newId.current ??= uuidv7();
    try {
      await planDate(planned?.id ?? newId.current, kit.id, at.toISOString());
      await refresh().catch(() => {});
      AccessibilityInfo.announceForAccessibilityWithOptions(t('dates.setAnnounce', { time: when(times.mine) }), { queue: true });
      // The library, where "Your next date" is at the top; `top` scrolls a library that was already open.
      router.dismissTo(`/dates?top=${Date.now()}` as never);
    } catch (e) {
      if (errorCode(e) === 'PRO_REQUIRED') setAsked(true); else setError(friendlyError(e));
      void refresh();
    } finally { flying.current = false; setBusy(false); }
  };

  const cancel = async () => {
    if (flying.current || !planned) return;
    flying.current = true; setBusy(true); setError(null); setSheet(null);
    try {
      await cancelDatePlan(planned.id);
      await refresh().catch(() => {});
      leave();
    } catch (e) { setError(friendlyError(e)); void refresh(); } finally { flying.current = false; setBusy(false); }
  };

  const heading = { fontFamily: fonts.bold, fontSize: 12, letterSpacing: 0.5, color: c.textMuted, marginBottom: spacing.sm } as const;
  const reminder = (Icon: LucideIcon, text: string) => (
    <View accessible style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.sm }}>
      <Icon size={20} color={c.text} />
      <Text style={{ flex: 1, fontFamily: fonts.medium, fontSize: 14, color: c.text }}>{text}</Text>
    </View>
  );
  const note = { fontFamily: fonts.medium, fontSize: 13, color: c.textMuted, textAlign: 'center' } as const;

  return (
    <Screen style={{ padding: 0 }}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, padding: spacing.lg }}>
        <BackRow />
        <H1 style={{ marginBottom: spacing.xs }}>{title}</H1>
        <Body muted style={{ marginBottom: spacing.md }}>{t('dates.planSub', { title: kit.title, count: kit.minutes })}</Body>
        {planned && planned.kit_id !== kit.id ? <Body muted style={{ marginBottom: spacing.md }}>{t('dates.replaces', { title: planned.title })}</Body> : null}
        {q.isError ? <QueryNotice q={q} /> : null}
        <View pointerEvents={busy ? 'none' : 'auto'}>
          <Text style={heading}>{t('dates.day')}</Text>
          <DateDayStrip days={planDays(now, zones.mine)} selected={dateKey(picked)} onSelect={(d) => { setError(null); setPicked({ ...picked, ...d }); }} />
          <Text style={[heading, { marginTop: spacing.md }]}>{t('dates.time')}</Text>
          <Card>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm }}>
              <View accessible accessibilityLiveRegion="polite" style={{ flexShrink: 1 }}>
                <Text style={{ fontFamily: fonts.bold, fontSize: 18, color: c.text }}>{mine}</Text>
                <Text style={{ fontFamily: fonts.medium, fontSize: 14, color: c.textMuted }}>{theirs}</Text>
              </View>
              <PressableScale onPress={() => setSheet('time')} accessibilityLabel={`${t('dates.changeTime')}, ${mine}`} style={{ minHeight: 44, minWidth: 44, justifyContent: 'center' }}>
                <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.link }}>{t('dates.change')}</Text>
              </PressableScale>
            </View>
            <View style={{ alignSelf: 'flex-start', marginTop: spacing.sm, borderRadius: radii.pill, paddingHorizontal: spacing.md, paddingVertical: spacing.xs, backgroundColor: fit === 'good' ? c.mintTint : c.butterTint }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: fit === 'good' ? c.onMint : c.onButter }}>{fitText}</Text>
            </View>
          </Card>
          {reminders.day || reminders.hour ? (
            <Card>
              <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{t('dates.remindTitle')}</Text>
              {reminders.day ? reminder(Bell, t('dates.remindDay')) : null}
              {reminders.hour ? reminder(Clock, t('dates.remindHour')) : null}
            </Card>
          ) : null}
        </View>
      </ScrollView>
      <View style={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.sm }}>
        {free ? <Text style={note}>{t('dates.firstFree')}</Text> : null}
        {problem || error ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.text, textAlign: 'center' }}>{problem ? t(problem === 'soon' ? 'dates.tooSoon' : 'dates.tooFar') : error}</Text> : null}
        {changing ? (
          <PressableScale onPress={() => setSheet('cancel')} disabled={busy} accessibilityLabel={t('dates.cancelDate')} style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.link }}>{t('dates.cancelDate')}</Text>
          </PressableScale>
        ) : null}
        <Button title={t(busy ? 'dates.saving' : changing ? 'dates.saveTime' : 'dates.setDate')} onPress={() => { void save(); }} disabled={busy || !!problem} />
      </View>
      <TimePickerSheet visible={sheet === 'time'} kind="date" value={picked.hour * 60 + picked.minute} use24={use24}
        onDone={(m) => { setError(null); setPicked({ ...picked, hour: Math.floor(m / 60), minute: m % 60 }); setSheet(null); }} onCancel={() => setSheet(null)} />
      <Sheet visible={sheet === 'cancel'} title={t('dates.cancelAsk')} onClose={() => setSheet(null)}>
        <Body muted style={{ textAlign: 'center' }}>{partner ? t('dates.cancelBodyName', { name: partner }) : t('dates.cancelBodyThey')}</Body>
        <View>
          <Button title={t('dates.keepDate')} onPress={() => setSheet(null)} />
          <PressableScale onPress={() => { void cancel(); }} accessibilityLabel={t('dates.cancelDate')} style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.link }}>{t('dates.cancelDate')}</Text>
          </PressableScale>
        </View>
      </Sheet>
      <DateProSheet visible={asked && !live && !data.pro} onClose={() => setAsked(false)} />
    </Screen>
  );
}
