// Secret mission: one small thing to do for them this week. Only my own text is ever shown; the partner only sees "done".
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useMyCouple } from '../src/lib/AppProvider';
import { useMissionActions, useMyMission, usePartnerMission } from '../src/lib/togetherHooks';
import { friendlyError } from '../src/lib/errors';
import { useProGate } from '../src/components/ProMomentSheet';
import { MAX_SWAPS, swapsLeft, weekLabel } from '../src/lib/sleepTogether';
import { Mochi } from '../src/components/Mochi';
import { ProChip } from '../src/components/ProBits';
import { BackRow } from '../src/components/PlaceholderScreen';
import { Body, Caption, H1, LoadingSkeleton, PressableScale, Screen } from '../src/ui';
import { useTheme } from '../src/theme/useTheme';
import { fonts, paperCard, radii, spacing } from '../src/theme/tokens';
import { OFFLINE_TEXT, offlineNoData } from '../src/lib/queryState';
import { useMochiColours } from '../src/lib/mochiColours';

export default function Missions() {
  const { them: mochiThem, themWear } = useMochiColours();
  const { c, mode } = useTheme();
  const { data: pair } = useMyCouple();
  const name = pair?.partner?.display_name ?? 'Your person';
  const mine = useMyMission();
  const theirs = usePartnerMission();
  const act = useMissionActions();
  const gate = useProGate();
  const [err, setErr] = useState<string | null>(null);
  const m = mine.data;
  const done = !!m?.done_at;
  const left = swapsLeft(m?.swaps ?? 0);
  const run = (fn: () => Promise<unknown>) => { setErr(null); fn().catch((e) => { if (!gate.handleError(e)) setErr(friendlyError(e)); }); };
  const swap = () => { if (gate.check('mission_swap')) run(act.swap); };
  const partnerDone = !!theirs.data?.done_at;
  const onFill = mode === 'light' ? '#FFFFFF' : c.onPrimary;

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ gap: spacing.lg, paddingBottom: spacing.xl }} showsVerticalScrollIndicator={false}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <BackRow />
          {m ? <Text style={{ fontFamily: fonts.semibold, fontSize: 13, color: c.textMuted }}>{weekLabel(m.week_start)}</Text> : null}
        </View>
        <H1 style={{ marginBottom: 0 }}>Your secret mission</H1>

        {mine.isLoading ? <LoadingSkeleton rows={1} /> : !m ? (
          <Body muted>{offlineNoData(mine) ? OFFLINE_TEXT : mine.isError ? 'Could not load this week’s mission. Try again in a moment.' : 'No mission yet this week. One will turn up.'}</Body>
        ) : (
          <>
            <View accessible accessibilityLabel={`Your secret mission, only you can see this. ${m.body}`} style={{ backgroundColor: paperCard.paper, borderRadius: 6, paddingTop: 26, paddingBottom: 20, paddingHorizontal: 22, transform: [{ rotate: '-1.2deg' }], shadowColor: '#785040', shadowOpacity: 0.14, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 3, marginTop: spacing.sm }}>
              <View pointerEvents="none" style={{ position: 'absolute', top: -10, left: 120, width: 90, height: 22, backgroundColor: 'rgba(249,211,218,0.85)', transform: [{ rotate: '3deg' }] }} />
              <Text style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: paperCard.accent }}>ONLY YOU CAN SEE THIS</Text>
              <Text style={{ fontFamily: fonts.hand, fontSize: 30, lineHeight: 34, color: paperCard.ink, marginTop: 8 }}>{m.body}</Text>
              <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: paperCard.muted, marginTop: 10 }}>{`${name} won’t know until you mark it done.`}</Text>
            </View>

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <PressableScale haptic disabled={done || act.busy} onPress={() => run(act.complete)} accessibilityLabel={done ? `Done. ${name} will know.` : 'I did it'} containerStyle={{ flex: 1.4 }}
                style={{ minHeight: 52, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: done ? c.success : c.primary, paddingHorizontal: spacing.md, opacity: act.busy ? 0.6 : 1 }}>
                <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: onFill }}>{done ? `Done. ${name} will know.` : 'I did it'}</Text>
              </PressableScale>
              {!done ? (
                <PressableScale disabled={(gate.pro && left === 0) || act.busy} onPress={swap} accessibilityLabel={!gate.pro ? 'Another one. Part of Farbeat Pro' : left === 0 ? 'Another one. No swaps left this week' : `Another one. ${left} swap${left === 1 ? '' : 's'} left this week`} containerStyle={{ flex: 1 }}
                  style={{ minHeight: 52, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surface, borderWidth: 2, borderColor: c.border, opacity: gate.pro && left === 0 ? 0.5 : 1, flexDirection: 'row', gap: 6 }}>
                  <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.link }}>Another one</Text>
                  {!gate.pro ? <ProChip /> : null}
                </PressableScale>
              ) : null}
            </View>
            {!done && gate.pro ? <Caption style={{ marginTop: -spacing.sm }}>{left === 0 ? 'That’s all the swaps this week. This one is yours, and it’s a good one.' : `${left} of ${MAX_SWAPS} swaps left this week`}</Caption> : null}
            {err ? <Body style={{ color: c.warning }}>{err}</Body> : null}
          </>
        )}

        <View accessible accessibilityLabel={partnerDone ? `${name} finished theirs` : `${name} has one too this week`} style={{ backgroundColor: c.lavenderTint, borderRadius: 22, borderWidth: 3, borderColor: c.edgeSoft, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Mochi mood={partnerDone ? 'call' : 'happy'} color={mochiThem} wear={themWear} size={52} still />
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{partnerDone ? `${name} finished theirs` : `${name} has one too this week`}</Text>
            <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: c.onLavender }}>{partnerDone ? 'Keep an eye out for something small.' : 'You’ll both find out when it’s done.'}</Text>
          </View>
        </View>
      </ScrollView>
      {gate.sheet}
    </Screen>
  );
}
