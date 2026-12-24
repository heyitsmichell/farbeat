// The ways into date nights from the rest of the app. Every caller renders these only when DATE_NIGHTS_LIVE is true.
import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { CalendarHeart, ChevronRight, ListTodo } from 'lucide-react-native';
import { useT } from '../../i18n';
import { useUses24h } from '../../lib/clockFormat';
import { bothTimes, dateClockKept, todayCard, weekdayIndex, wishCounts } from '../../lib/dates';
import { useBucket, useDateNights } from '../../lib/datesHooks';
import { usePeople } from '../../lib/visitHooks';
import { dayDiff, instantToZoned } from '../../lib/visitLogic';
import { PressableScale, StickerTile, TileIcon, TileText } from '../../ui';
import { dayText } from '../visit/format';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii, spacing } from '../../theme/tokens';
import { Tag } from './KitCards';

const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

/** Together: the tile, with the planned time on it when there is one. */
export function DateNightsTile({ now }: { now: Date }) {
  const t = useT();
  const router = useRouter();
  const use24 = useUses24h();
  const { zones } = usePeople();
  const planned = useDateNights().data?.planned;
  let line = t('dates.tileIdle');
  if (planned) {
    const p = bothTimes(new Date(planned.planned_at), zones).mine;
    const day = Math.abs(dayDiff(instantToZoned(now, zones.mine), p)) < 7 ? t(`listen.date.shortWeekdays.${DAY_KEYS[weekdayIndex(p)]}`) : `${dayText(p, now)},`;
    line = `${day} ${dateClockKept(p, use24)} · ${planned.title}`;
  }
  return (
    <PressableScale onPress={() => router.push('/dates' as never)} haptic accessibilityRole="link" accessibilityLabel={`${t('dates.title')}. ${line}`}>
      <StickerTile pastel="butter" style={{ minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: spacing.lg, paddingVertical: spacing.md }}>
        <TileIcon icon={CalendarHeart} size={34} />
        <View style={{ flex: 1 }}>
          <TileText style={{ fontFamily: fonts.bold, fontSize: 17 }}>{t('dates.title')}</TileText>
          <TileText style={{ fontFamily: fonts.medium, fontSize: 13 }}>{line}</TileText>
        </View>
      </StickerTile>
    </PressableScale>
  );
}

/** Today, on the day of a planned date. */
export function DateTonightCard({ now }: { now: Date }) {
  const { c } = useTheme();
  const t = useT();
  const router = useRouter();
  const use24 = useUses24h();
  const { zones, partner } = usePeople();
  const planned = useDateNights().data?.planned;
  const today = todayCard(planned, now, zones);
  if (!planned || !today) return null;
  const theirs = dateClockKept(today.theirs, use24);
  const times = `${t('dates.forYou', { time: dateClockKept(today.mine, use24) })} · ${partner ? t('dates.forName', { time: theirs, name: partner }) : t('dates.forThem', { time: theirs })}`;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, backgroundColor: c.surface, borderRadius: radii.card, borderWidth: 1.5, borderColor: c.border, padding: spacing.lg, marginBottom: spacing.md }}>
      <View accessible style={{ flexGrow: 1, flexShrink: 1, flexBasis: 180, gap: spacing.xs }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: c.link }}>{t(today.tonight ? 'dates.tonight' : 'dates.today')}</Text>
        <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.text }}>{planned.title}</Text>
        <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: c.textMuted }}>{times}</Text>
      </View>
      <PressableScale onPress={() => router.push((planned.kit_id ? `/dates/${planned.kit_id}` : '/dates') as never)} haptic accessibilityLabel={`${t('dates.getReady')}, ${planned.title}`}
        style={{ minHeight: 44, borderRadius: radii.pill, backgroundColor: c.primary, paddingHorizontal: spacing.lg, justifyContent: 'center' }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.onPrimary }}>{t('dates.getReady')}</Text>
      </PressableScale>
    </View>
  );
}

/** Date Vault: the way to the bucket list. */
export function BucketEntry() {
  const { c } = useTheme();
  const t = useT();
  const router = useRouter();
  const wishes = useBucket().data?.wishes;
  const n = wishes ? wishCounts(wishes) : null;
  const line = n ? `${t('bucket.wishes', { count: n.total })}, ${t('bucket.done', { count: n.done })}` : '';
  return (
    <PressableScale onPress={() => router.push('/vault/bucket' as never)} haptic accessibilityRole="link" accessibilityLabel={`${t('bucket.entry')}. ${line}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 72, padding: spacing.md, marginTop: spacing.md, borderRadius: radii.card, borderWidth: 1.5, borderColor: c.border, backgroundColor: c.surface }}>
      <ListTodo size={24} color={c.text} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{t('bucket.entry')}</Text>
        {line ? <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: c.textMuted }}>{line}</Text> : null}
      </View>
      <ChevronRight size={20} color={c.text} />
    </PressableScale>
  );
}

/** A Vault match that has a date night behind it. */
export function GuidedRow({ kitId }: { kitId: string }) {
  const { c } = useTheme();
  const t = useT();
  const router = useRouter();
  const kit = useDateNights().data?.kits.find((k) => k.id === kitId);
  if (!kit) return null;
  return (
    <PressableScale onPress={() => router.push(`/dates/${kit.id}` as never)} accessibilityRole="link" accessibilityLabel={`${t('bucket.matchStep')}, ${kit.title}${kit.playable ? '' : `, ${t('dates.proA11y')}`}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 52, marginTop: spacing.md, paddingHorizontal: spacing.lg, borderRadius: radii.pill, borderWidth: 2, borderColor: c.edgeButton }}>
      <Text style={{ flex: 1, fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{t('bucket.matchStep')}</Text>
      {kit.playable ? null : <Tag kind="pro" />}
      <ChevronRight size={18} color={c.text} />
    </PressableScale>
  );
}
