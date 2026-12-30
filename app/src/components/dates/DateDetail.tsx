// One date: what it is, my "Before" list, what happens, and the ways to begin. Used full screen and as the right pane.
import { useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Check } from 'lucide-react-native';
import { useT } from '../../i18n';
import { startDate, type DateKitDetail } from '../../lib/datesApi';
import { canPlan, costKey, DATES_PART2_ROUTES, DATES_PART3_ROUTES, groupTitles, startChoice, startId } from '../../lib/dates';
import { useDateKit, useDateNights, useLike, usePrep } from '../../lib/datesHooks';
import { friendlyError, errorCode } from '../../lib/errors';
import { useIsLive } from '../../lib/pro';
import { uuidv7 } from '../../sync/uuidv7';
import { Button, Card, PressableScale, StickerTile, TileText } from '../../ui';
import { BackRow } from '../PlaceholderScreen';
import { Mochi } from '../Mochi';
import { useTheme } from '../../theme/useTheme';
import { haptics } from '../../theme/haptics';
import { fonts, radii, spacing } from '../../theme/tokens';
import { DateProSheet } from './DateProSheet';
import { LikeButton } from './KitCards';
import { QueryNotice } from './Loading';
import { kitLook, KitArt } from './look';
import { useMochiColours } from '../../lib/mochiColours';

export function DateDetail({ kitId, partner, embedded }: { kitId: string; partner: string | null; embedded?: boolean }) {
  const { them: mochiThem } = useMochiColours();
  const { c } = useTheme();
  const t = useT();
  const router = useRouter();
  const q = useDateKit(kitId);
  const nightsQ = useDateNights();
  const { like, error: likeError } = useLike();
  const { tick, error: prepError } = usePrep(kitId);
  const live = useIsLive();
  const [asked, setAsked] = useState(false);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const freshId = useRef<string | null>(null); // kept until it works, so a retry is the same date
  const flying = useRef(false);

  const kit: DateKitDetail | undefined = q.data;
  const nights = nightsQ.data;
  const planned = !!kit && nights?.planned?.kit_id === kit.id;
  const choice = startChoice(DATES_PART2_ROUTES ? nights?.live : null, kitId);
  const rows = kit ? groupTitles(kit.step_titles.map((title, i) => {
    const step = kit.custom ? kit.steps?.[i] : null;
    return step?.kind === 'timer' && step.seconds ? t('dates.stepTimed', { title, count: Math.ceil(step.seconds / 60) }) : title;
  })) : [];
  const carryOn = (id: string) => router.push(`/dates/live/${id}` as never);

  const toggleLike = async () => {
    if (!kit) return;
    const res = await like(kit.id, kit.liked !== true);
    if (res?.new_match) haptics.dateMatch();
  };
  const plan = () => {
    if (!kit || !nights) return;
    if (planned || canPlan(nights, kit)) router.push(`/dates/plan?kit=${kit.id}` as never);
    else setAsked(true);
  };
  const start = async () => {
    if (!kit || !nights || flying.current) return;
    if (!kit.playable) { setAsked(true); return; }
    flying.current = true; setStarting(true); setStartError(null);
    try {
      const session = await startDate(startId(nights.planned, kit.id, () => (freshId.current ??= uuidv7())), kit.id, true);
      freshId.current = null;
      router.push(`/dates/live/${session.id}` as never);
    } catch (e) {
      if (errorCode(e) === 'PRO_REQUIRED') setAsked(true); else setStartError(friendlyError(e));
    } finally { flying.current = false; setStarting(false); }
  };

  const error = likeError ?? prepError ?? startError;
  const heading = { fontFamily: fonts.display, fontSize: 22, color: c.text, marginBottom: spacing.sm } as const;
  const chips = kit ? [
    t('dates.minutes', { count: kit.minutes }),
    kit.custom ? '' : t(costKey(kit.budget)),
    kit.needs_kitchen ? t('dates.kitchen') : '',
    nights?.together ? '' : t('dates.onCall'),
  ].filter(Boolean) : [];

  return (
    <View style={{ flex: 1 }}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: spacing.lg }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm }}>
          {embedded ? null : <BackRow />}
          <View style={{ flex: 1 }} />
          {DATES_PART3_ROUTES && kit?.custom ? (
            <PressableScale onPress={() => { if (nights && !nights.pro) setAsked(true); else router.push(`/dates/edit?kit=${kit.id}` as never); }} accessibilityLabel={t('dates.edit')}
              style={{ minHeight: 44, borderRadius: radii.pill, borderWidth: 1.5, borderColor: c.edgeButton, backgroundColor: c.surface, paddingHorizontal: spacing.lg, justifyContent: 'center' }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: c.text }}>{t('dates.edit')}</Text>
            </PressableScale>
          ) : null}
          {kit ? <LikeButton title={kit.title} liked={kit.liked === true} onPress={() => { void toggleLike(); }} /> : null}
        </View>
        {!kit || q.isError ? <QueryNotice q={q} /> : null}
        {kit ? (
          <>
            <StickerTile pastel={kitLook(kit.slug).pastel} style={{ alignItems: 'center', padding: spacing.lg, gap: spacing.sm, marginBottom: spacing.md, transform: [{ rotate: '-1deg' }] }}>
              <KitArt slug={kit.slug} />
              <TileText style={{ fontFamily: fonts.display, fontSize: 26, textAlign: 'center' }}>{kit.title}</TileText>
              <TileText style={{ fontFamily: fonts.medium, fontSize: 15, textAlign: 'center' }}>{kit.custom ? t('dates.madeTogether') : kit.summary ?? ''}</TileText>
            </StickerTile>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.md }}>
              {chips.map((label) => (
                <View key={label} style={{ minHeight: 32, borderRadius: radii.pill, borderWidth: 2, borderColor: c.edgeButton, backgroundColor: c.surface, paddingHorizontal: spacing.md, justifyContent: 'center' }}>
                  <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: c.text }}>{label}</Text>
                </View>
              ))}
            </View>
            {kit.prep.length ? (
              <Card>
                <Text accessibilityRole="header" style={heading}>{t('dates.before')}</Text>
                <Text style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 0.5, color: c.textMuted }}>{t('dates.yourList')}</Text>
                {kit.prep.map((item, i) => {
                  const done = kit.my_done.includes(i);
                  return (
                    <PressableScale key={`${i} ${item}`} onPress={() => { void tick(i, !done); }} haptic accessibilityRole="checkbox" accessibilityLabel={item} accessibilityState={{ checked: done }}
                      style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.xs }}>
                      <View style={{ width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: done ? c.success : c.textMuted, backgroundColor: done ? c.mintTint : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                        {done ? <Check size={14} color={c.success} strokeWidth={3} /> : null}
                      </View>
                      <Text style={{ flex: 1, fontFamily: fonts.semibold, fontSize: 15, color: c.text }}>{item}</Text>
                    </PressableScale>
                  );
                })}
                {kit.partner_ready ? (
                  <View accessible style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderTopWidth: 1, borderTopColor: c.border, paddingTop: spacing.md, marginTop: spacing.sm }}>
                    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"><Mochi size={32} color={mochiThem} still /></View>
                    <Text style={{ flex: 1, fontFamily: fonts.bold, fontSize: 15, color: c.success }}>{partner ? t('dates.partnerReady', { name: partner }) : t('dates.theyReady')}</Text>
                  </View>
                ) : null}
              </Card>
            ) : null}
            <Card>
              <Text accessibilityRole="header" style={heading}>{t('dates.whatHappens')}</Text>
              {rows.map((row, i) => {
                const text = row.count > 1 ? t('dates.stepRun', { title: row.title, count: row.count }) : row.title;
                return (
                  <View key={`${i} ${row.title}`} accessible style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 34 }}>
                    <View style={{ minWidth: 26, minHeight: 26, borderRadius: 13, backgroundColor: c.blushTint, alignItems: 'center', justifyContent: 'center' }}>
                      <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: c.onBlush }}>{i + 1}</Text>
                    </View>
                    <Text style={{ flex: 1, fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{text}</Text>
                  </View>
                );
              })}
            </Card>
          </>
        ) : null}
        {kit ? (
          <View>
            {nightsQ.isError ? <QueryNotice q={nightsQ} /> : null}
            {error ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.text, textAlign: 'center' }}>{error}</Text> : null}
            {choice.kind === 'thisOne' ? <Button title={t('dates.carryOn')} onPress={() => carryOn(choice.id)} /> : (
              <>
                <Button title={t(planned ? 'dates.changeTime' : 'dates.pickTime')} onPress={plan} disabled={!nights} />
                {choice.kind === 'other' ? <Button title={t('dates.carryOnWith', { title: choice.title })} variant="ghost" onPress={() => carryOn(choice.id)} />
                  : DATES_PART2_ROUTES ? <Button title={t('dates.startNow')} variant="ghost" onPress={() => { void start(); }} disabled={starting || !nights} /> : null}
              </>
            )}
            {nights && choice.kind !== 'thisOne' && !planned && !nights.pro && nights.can_plan_free && kit.playable ? (
              <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: c.textMuted, textAlign: 'center', marginTop: spacing.xs }}>{t('dates.firstFree')}</Text>
            ) : null}
          </View>
        ) : null}
      </ScrollView>
      <DateProSheet visible={asked && !live && !nights?.pro} onClose={() => setAsked(false)} />
    </View>
  );
}
