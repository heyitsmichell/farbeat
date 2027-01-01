// Same-time ritual: tea, cook, song or moon, started on one phone and tapped into on the other. Cargo is awarded by the server.
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useAuth, useMyCouple } from '../src/lib/AppProvider';
import { useMyProfile } from '../src/lib/phase2Hooks';
import { useLatestRitual, useRitualActions, useTick } from '../src/lib/togetherHooks';
import { RITUAL_COPY, RITUAL_KINDS, RITUAL_MIN_SECONDS, formatTimer, isOpenRitual, ritualElapsedSec, ritualPhase, type RitualKind } from '../src/lib/together';
import { clockLabel } from '../src/lib/callWindow';
import { localMinutes } from '../src/lib/time';
import { friendlyError } from '../src/lib/errors';
import { useProGate } from '../src/components/ProMomentSheet';
import { ProChip } from '../src/components/ProBits';
import { useLiveMoment } from '../src/lib/pro';
import { CupIcon, MoonIcon, MusicNoteIcon, PanIcon } from '../src/components/icons';
import { Mochi } from '../src/components/Mochi';
import { BackRow } from '../src/components/PlaceholderScreen';
import { Body, Button, Card, PressableScale, Screen, StickerTile, TileIcon, TileText, type Pastel } from '../src/ui';
import { haptics } from '../src/theme/haptics';
import { useUses24h } from '../src/lib/clockFormat';
import { useTheme } from '../src/theme/useTheme';
import { fonts, spacing } from '../src/theme/tokens';
import { useMochiColours } from '../src/lib/mochiColours';

const ICON = { tea: CupIcon, cook: PanIcon, song: MusicNoteIcon, moon: MoonIcon } as const;
const PASTEL: Record<RitualKind, Pastel> = { tea: 'mint', cook: 'butter', song: 'lavender', moon: 'sky' };

export default function Ritual() {
  const { me: mochiMe, them: mochiThem, meWear, themWear } = useMochiColours();
  const { c } = useTheme();
  const use24 = useUses24h();
  const { session } = useAuth();
  const userId = session?.user.id;
  const { data: pair } = useMyCouple();
  const { data: me } = useMyProfile();
  const { ritual } = useLatestRitual();
  const act = useRitualActions();
  const gate = useProGate();
  const [err, setErr] = useState<string | null>(null);
  const partner = pair?.partner;
  const name = partner?.display_name ?? 'Your person';
  const nowMs = useTick(1000);

  const open = ritual && isOpenRitual(ritual, nowMs) ? ritual : null;
  const phase = ritualPhase(open);
  const mine = !!open && open.started_by === userId;
  const sec = open ? ritualElapsedSec(open, nowMs) : 0;
  const myTz = me?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const now = new Date(nowMs);

  useLiveMoment(!!open && phase !== 'ended');
  const run = async (fn: () => Promise<unknown>) => {
    setErr(null);
    try { await fn(); haptics.vibeSent(); } catch (e) { haptics.gentleFailure(); if (!gate.handleError(e)) setErr(friendlyError(e)); }
  };
  const startKind = (k: RitualKind) => { if (gate.check('ritual', { ritualKind: k })) void run(() => act.start(k)); };

  return (
    <Screen style={{ padding: 0 }}>
      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxl }}>
        <BackRow />
        <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 30, color: c.text, marginBottom: spacing.md }}>Same time</Text>

        {phase === 'none' || phase === 'ended' ? (
          <>
            <Body muted style={{ marginBottom: spacing.md }}>{`Pick one. ${name} gets a nudge to tap in, and you do it side by side.`}</Body>
            <View style={{ gap: spacing.md }}>
              {RITUAL_KINDS.map((k) => (
                <PressableScale key={k} haptic disabled={act.busy} onPress={() => startKind(k)} accessibilityLabel={`Start: ${RITUAL_COPY[k].label}${!gate.pro && !gate.free.ritual_free_kinds.includes(k) ? '. Farbeat Pro' : ''}`}>
                  <StickerTile pastel={PASTEL[k]} style={{ minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg }}>
<TileIcon icon={ICON[k]} size={30} />
                    <TileText style={{ fontFamily: fonts.bold, fontSize: 18, flex: 1 }}>{RITUAL_COPY[k].label}</TileText>
                    {!gate.pro && !gate.free.ritual_free_kinds.includes(k) ? <ProChip /> : null}
                  </StickerTile>
                </PressableScale>
              ))}
            </View>
            <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: c.textMuted, marginTop: spacing.md }}>The plane picks something up when you finish.</Text>
          </>
        ) : null}

        {open && phase === 'waiting' ? (
          <Card style={{ alignItems: 'center', gap: spacing.md }}>
            <Mochi mood="happy" size={110} />
            <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.display, fontSize: 22, color: c.text, textAlign: 'center' }}>{RITUAL_COPY[open.kind].title}</Text>
            {mine ? (
              <>
                <Body muted style={{ textAlign: 'center' }}>{`Waiting for ${name} to tap in`}</Body>
                <Button title="Never mind" variant="ghost" disabled={act.busy} onPress={() => void run(() => act.end(open.id))} />
              </>
            ) : (
              <>
                <Body style={{ textAlign: 'center' }}>{`${name} started this one. Tap in when you’re ready.`}</Body>
                <View style={{ alignSelf: 'stretch' }}><Button title="Tap in" disabled={act.busy} onPress={() => void run(() => act.join(open.id))} /></View>
              </>
            )}
          </Card>
        ) : null}

        {open && phase === 'together' ? (
          <Card style={{ alignItems: 'center', gap: spacing.md }}>
            <View accessible accessibilityLabel="Both tapped in" style={{ backgroundColor: c.mintTint, borderRadius: 999, paddingHorizontal: 12, minHeight: 32, justifyContent: 'center' }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: c.onMint }}>Both tapped in</Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: spacing.md }} importantForAccessibility="no-hide-descendants">
              <Mochi mood="happy" size={104} color={mochiThem} wear={themWear} />
              <Mochi mood="happy" size={104} color={mochiMe} wear={meWear} />
            </View>
            <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.display, fontSize: 22, color: c.text, textAlign: 'center' }}>{RITUAL_COPY[open.kind].title}</Text>
            <Text style={{ fontFamily: fonts.medium, fontSize: 14, color: c.textMuted }}>
              {`yours ${clockLabel(localMinutes(now, myTz), use24)} · ${name} ${clockLabel(localMinutes(now, partner?.timezone ?? 'UTC'), use24)}`}
            </Text>
            <View accessible accessibilityRole="timer" accessibilityLabel={`Together so far ${formatTimer(sec)}`} style={{ alignItems: 'center' }}>
              <Text style={{ fontFamily: fonts.number, fontSize: 48, color: c.text }}>{formatTimer(sec)}</Text>
              <Text style={{ fontFamily: fonts.semibold, fontSize: 13, color: c.textMuted }}>together so far</Text>
            </View>
            {sec < RITUAL_MIN_SECONDS ? <Text style={{ fontFamily: fonts.medium, fontSize: 14, color: c.text, textAlign: 'center' }}>Stay a minute and the plane picks something up.</Text> : null}
            <View style={{ alignSelf: 'stretch' }}><Button title="We’re done" disabled={act.busy} onPress={() => void run(() => act.end(open.id))} /></View>
            <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: c.textMuted, textAlign: 'center' }}>{`The plane picks up ${RITUAL_COPY[open.kind].cargo} when you finish.`}</Text>
          </Card>
        ) : null}

        {err ? <Text accessibilityRole="alert" style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.warning, marginTop: spacing.sm }}>{err}</Text> : null}
      </ScrollView>
      {gate.sheet}
    </Screen>
  );
}
