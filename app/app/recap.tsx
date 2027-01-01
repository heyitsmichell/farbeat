import { ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useMyCouple } from '../src/lib/AppProvider';
import { useAnchorTz, useRecap } from '../src/lib/momentsHooks';
import { isQuiet, monthName, parseMonthKey, recapMonth, type Recap } from '../src/lib/recap';
import { Body, Grain, Hand, IconButton, LoadingSkeleton, Reveal, Screen, StickerTile, softShadow, type Pastel } from '../src/ui';
import { Artwork } from '../src/components/SongCard';
import { Mochi } from '../src/components/Mochi';
import { BackIcon } from '../src/components/icons';
import { useTheme } from '../src/theme/useTheme';
import { fonts, radii, spacing } from '../src/theme/tokens';
import { goBack } from '../src/lib/goBack';
import { useMochiColours } from '../src/lib/mochiColours';

type Stat = { n: number; label: string; pastel: Pastel; big?: boolean; tilt: number };

function stats(r: Recap, partner: string): Stat[] {
  const all: Stat[] = [
    { n: r.daysOfUs, label: r.daysOfUs === 1 ? 'day together this month' : 'days together this month', pastel: 'blush', big: true, tilt: -1.2 },
    { n: r.heartsMine, label: r.heartsMine === 1 ? 'heart from you' : 'hearts from you', pastel: 'butter', tilt: 1 },
    { n: r.heartsTheirs, label: r.heartsTheirs === 1 ? `heart from ${partner}` : `hearts from ${partner}`, pastel: 'lavender', tilt: -0.8 },
    { n: r.heartbeats, label: r.heartbeats === 1 ? 'heartbeat' : 'heartbeats', pastel: 'sky', tilt: 0.9 },
    { n: r.hugsTheirs, label: r.hugsTheirs === 1 ? `hug from ${partner}` : `hugs from ${partner}`, pastel: 'mint', tilt: -1 },
    { n: r.hugsMine, label: r.hugsMine === 1 ? 'hug from you' : 'hugs from you', pastel: 'mint', tilt: 0.8 },
    { n: r.promptsBoth, label: r.promptsBoth === 1 ? 'question you both answered' : 'questions you both answered', pastel: 'lavender', tilt: 0.7 },
    { n: r.handHolds, label: r.handHolds === 1 ? 'time holding hands' : 'times holding hands', pastel: 'butter', tilt: -0.6 },
    { n: r.letters, label: r.letters === 1 ? 'letter' : 'letters', pastel: 'sky', tilt: 1.1 },
  ];
  return all.filter((s) => s.n > 0);
}

const plural = (n: number) => (n === 1 ? 'song' : 'songs');
function songsLine(r: Recap, partner: string): string {
  if (r.songsMine && r.songsTheirs) return `${r.songsMine} ${plural(r.songsMine)} from you, ${r.songsTheirs} from ${partner}`;
  if (r.songsMine) return `${r.songsMine} ${plural(r.songsMine)} from you`;
  return `${r.songsTheirs} ${plural(r.songsTheirs)} from ${partner}`;
}

export default function Recap() {
  const { me: mochiMe, them: mochiThem, meWear, themWear } = useMochiColours();
  const { c } = useTheme();
  const { m } = useLocalSearchParams<{ m?: string }>();
  const { data: pair } = useMyCouple();
  const tz = useAnchorTz();
  const cur = parseMonthKey(String(m ?? '')) ?? (tz ? recapMonth(new Date(), tz) : null);
  const { recap, isLoading, isError } = useRecap(cur?.year ?? 0, cur?.month0 ?? 0, cur ? tz : undefined);
  const partner = pair?.partner?.display_name ?? 'your person';
  const title = cur ? `${monthName(cur.month0)}, together` : 'Your month';
  const list = recap && !isQuiet(recap) ? stats(recap, partner) : [];

  return (
    <Screen style={{ padding: 0 }}>
      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxl }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: spacing.sm }}>
          <IconButton icon={BackIcon} label="Back" onPress={() => goBack()} />
        </View>
        {isLoading || !cur ? <LoadingSkeleton rows={4} /> : isError || !recap ? (
          <Body muted>This month will show up in a moment. Pull it up again if it does not.</Body>
        ) : (
          <Reveal>
            <View style={{ backgroundColor: c.surfaceAlt, borderRadius: radii.hero, borderWidth: 1.5, borderColor: c.border, padding: spacing.xl, overflow: 'hidden', ...softShadow(c, 0.7) }}>
              <Grain opacity={0.07} />
              <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 30, lineHeight: 36, color: c.text }}>{title}</Text>
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: spacing.xs, marginTop: spacing.sm, marginBottom: spacing.md }}>
                {/* Same colours as everywhere else: me yellow, my person pink (QA-P2-244). */}
                <Mochi mood="happy" color={mochiMe} wear={meWear} size={64} still />
                <Mochi mood="happy" color={mochiThem} wear={themWear} size={52} still />
                <Text style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.textMuted, marginLeft: spacing.sm, flex: 1 }}>{`You and ${partner}`}</Text>
              </View>

              {isQuiet(recap) ? (
                <Hand style={{ fontSize: 30, lineHeight: 36, marginVertical: spacing.lg }}>Quiet month. Still yours.</Hand>
              ) : (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, alignItems: 'flex-start' }}>
                  {list.map((s) => (
                    <View key={s.label} accessible accessibilityLabel={`${s.n} ${s.label}`} style={{ transform: [{ rotate: `${s.tilt}deg` }], width: s.big ? '100%' : undefined, minWidth: s.big ? undefined : '30%', flexGrow: s.big ? 0 : 1 }}>
                      <StickerTile pastel={s.pastel} style={{ paddingVertical: s.big ? spacing.lg : spacing.md, paddingHorizontal: spacing.lg, flexDirection: s.big ? 'row' : 'column', alignItems: s.big ? 'baseline' : 'flex-start', gap: s.big ? spacing.md : 0 }}>
                        <Text style={{ fontFamily: fonts.number, fontSize: s.big ? 56 : 34, lineHeight: s.big ? 60 : 38, color: c.text }}>{s.n}</Text>
                        <Text style={{ fontFamily: fonts.bold, fontSize: s.big ? 17 : 13, lineHeight: 18, color: c.text }}>{s.label}</Text>
                      </StickerTile>
                    </View>
                  ))}
                </View>
              )}

              {recap.songsMine + recap.songsTheirs > 0 && !isQuiet(recap) ? (
                <View style={{ marginTop: spacing.xl }} accessible accessibilityLabel={songsLine(recap, partner) + (recap.songOfMonth ? `. Song of the month: ${recap.songOfMonth.title}${recap.songOfMonth.artist ? ` by ${recap.songOfMonth.artist}` : ''}` : '')}>
                  <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.semibold, fontSize: 13, color: c.textMuted, marginBottom: spacing.xs }}>Our soundtrack</Text>
                  <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.bold, fontSize: 17, lineHeight: 22, color: c.text }}>{songsLine(recap, partner)}</Text>
                  {recap.songOfMonth ? (
                    <StickerTile pastel="sky" style={{ marginTop: spacing.sm, padding: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                      <Artwork uri={recap.songOfMonth.artwork_url} size={56} radius={12} />
                      <View style={{ flex: 1 }}>
                        <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.semibold, fontSize: 12, color: c.text }}>Song of the month</Text>
                        <Text maxFontSizeMultiplier={1.3} numberOfLines={2} style={{ fontFamily: fonts.bold, fontSize: 16, color: c.text }}>{recap.songOfMonth.title}</Text>
                        {recap.songOfMonth.artist ? <Text maxFontSizeMultiplier={1.3} numberOfLines={1} style={{ fontFamily: fonts.medium, fontSize: 13, color: c.text }}>{recap.songOfMonth.artist}</Text> : null}
                      </View>
                    </StickerTile>
                  ) : null}
                </View>
              ) : null}

              {recap.quote && !isQuiet(recap) ? (
                <View style={{ marginTop: spacing.xl }}>
                  <Text style={{ fontFamily: fonts.semibold, fontSize: 13, color: c.textMuted, marginBottom: spacing.xs }}>The first question you both answered</Text>
                  <Hand style={{ fontSize: 26, lineHeight: 31 }}>{`“${recap.quote.mine}”`}</Hand>
                  <Hand style={{ fontSize: 26, lineHeight: 31, marginTop: spacing.sm, marginLeft: spacing.lg }}>{`“${recap.quote.theirs}”`}</Hand>
                </View>
              ) : null}
            </View>
          </Reveal>
        )}
      </ScrollView>
    </Screen>
  );
}
