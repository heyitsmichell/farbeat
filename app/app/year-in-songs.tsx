// "<Year> in songs": a year of the songs you two sent each other, on one card. Year-agnostic; the Us tab and Our soundtrack offer it 1 Dec to 15 Jan.
// Farbeat Pro (R15-23, user 2026-12-04); the monthly recap's song count stays free.
import { useProGate } from '../src/components/ProMomentSheet';
import { ProChip } from '../src/components/ProBits';
import { ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useAuth, useMyCouple } from '../src/lib/AppProvider';
import { useAnchorTz, useYearInSongs } from '../src/lib/momentsHooks';
import { monthName } from '../src/lib/recap';
import { openLabel } from '../src/lib/songs';
import { yearInSongsWindow } from '../src/lib/yearInSongs';
import { Artwork, useOpenSong } from '../src/components/SongCard';
import { Body, Button, Grain, Hand, IconButton, LoadingSkeleton, PressableScale, Reveal, Screen, StickerTile, TileText, softShadow, type Pastel } from '../src/ui';
import { BackIcon, HeartIcon } from '../src/components/icons';
import { useTheme } from '../src/theme/useTheme';
import { fonts, radii, spacing } from '../src/theme/tokens';

export default function YearInSongs() {
  const { c } = useTheme();
  const router = useRouter();
  const open = useOpenSong();
  const { y } = useLocalSearchParams<{ y?: string }>();
  const { data: pair } = useMyCouple();
  const me = useAuth().session?.user.id;
  const tz = useAnchorTz();
  const asked = Number(y);
  const year = Number.isInteger(asked) && asked > 1999 && asked < 3000 ? asked : tz ? yearInSongsWindow(new Date(), tz) : null;
  const partner = pair?.partner?.display_name ?? 'your person';
  const partnerFirst = pair?.partner?.display_name ?? 'Them';
  const gate = useProGate();
  const locked = gate.known && !gate.pro;
  const { summary: s, isLoading, isError } = useYearInSongs(locked || !gate.known ? null : year, tz, partner);

  // R15-23: matches Figma 114:483 (small-caps labels, tile ink values, month and streak side by side).
  const facts: { label: string; value: string; pastel: Pastel; tilt: number }[] = [];
  const pair2: { label: string; value: string; pastel: Pastel; tilt: number }[] = [];
  if (s?.topArtist) facts.push({ label: 'Most played artist', value: `${s.topArtist.name} · ${s.topArtist.count} ${s.topArtist.count === 1 ? 'song' : 'songs'}`, pastel: 'butter', tilt: -0.8 });
  if (s?.firstSong) facts.push({ label: 'First song of the year', value: `${s.firstSong.artist ? `${s.firstSong.title} · ${s.firstSong.artist}` : s.firstSong.title}${s.firstSongDay ? `, ${s.firstSongDay}` : ''}`, pastel: 'mint', tilt: 0.6 });
  if (s?.busiestMonth != null) pair2.push({ label: 'Busiest month', value: `${monthName(s.busiestMonth)}${s.busiestMonthCount ? ` · ${s.busiestMonthCount}` : ''}`, pastel: 'sky', tilt: -0.5 });
  if (s && s.longestStreakDays > 1) pair2.push({ label: 'Longest streak', value: `${s.longestStreakDays} days`, pastel: 'blush', tilt: 0.7 });
  const fact = (f: (typeof facts)[number], half?: boolean) => (
    <View key={f.label} accessible accessibilityLabel={`${f.label}: ${f.value}`} style={{ flex: half ? 1 : undefined, transform: [{ rotate: `${f.tilt}deg` }] }}>
      <StickerTile pastel={f.pastel} style={{ flex: half ? 1 : undefined, paddingVertical: spacing.md, paddingHorizontal: spacing.lg, gap: 4 }}>
        <TileText style={{ fontFamily: fonts.bold, fontSize: 11, letterSpacing: 0.4 }}>{f.label.toUpperCase()}</TileText>
        <Text maxFontSizeMultiplier={1.3} numberOfLines={2}><TileText style={{ fontFamily: fonts.bold, fontSize: 17, lineHeight: 22 }}>{f.value}</TileText></Text>
      </StickerTile>
    </View>
  );

  return (
    <Screen style={{ padding: 0 }}>
      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxl }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: spacing.sm }}>
          <IconButton icon={BackIcon} label="Back" onPress={() => router.back()} />
        </View>
        {locked ? (
          <View style={{ backgroundColor: c.surfaceAlt, borderRadius: radii.hero, borderWidth: 1.5, borderColor: c.border, padding: spacing.xl, gap: spacing.md, ...softShadow(c, 0.7) }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
              <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 30, lineHeight: 36, color: c.text }}>{year != null ? `${year} in songs` : 'Your year in songs'}</Text>
              <ProChip />
            </View>
            <Body muted>{`Every song you and ${partner} sent each other this year, on one card. Part of Farbeat Pro. Your monthly recap always counts your songs.`}</Body>
            <Button title="See Farbeat Pro" onPress={() => gate.show('year_songs')} />
          </View>
        ) : isLoading || year == null || !gate.known ? <LoadingSkeleton rows={4} /> : isError || !s ? (
          <Body muted>Your year will show up in a moment. Open it again if it does not.</Body>
        ) : (
          <Reveal>
            <View style={{ backgroundColor: c.surfaceAlt, borderRadius: radii.hero, borderWidth: 1.5, borderColor: c.border, padding: spacing.xl, overflow: 'hidden', ...softShadow(c, 0.7) }}>
              <Grain opacity={0.07} />
              <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 30, lineHeight: 36, color: c.text }}>{`${s.year} in songs`}</Text>
              <View accessible accessibilityLabel={`${s.total} ${s.total === 1 ? 'song' : 'songs'}. ${s.mine} from you, ${s.theirs} from ${partner}`} style={{ marginTop: spacing.md }}>
                <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: spacing.md }}>
                  <Text maxFontSizeMultiplier={1.2} style={{ fontFamily: fonts.number, fontSize: 64, lineHeight: 68, color: c.text }}>{s.total}</Text>
                  <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.bold, fontSize: 17, color: c.text }}>{s.total === 1 ? 'song' : 'songs'}</Text>
                </View>
                <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.semibold, fontSize: 15, color: c.textMuted }}>{`${s.mine} from you, ${s.theirs} from ${partner}`}</Text>
              </View>

              <View style={{ gap: spacing.sm, marginTop: spacing.lg }}>
                {facts.map((f) => fact(f))}
                {pair2.length ? <View style={{ flexDirection: 'row', gap: spacing.sm }}>{pair2.map((f) => fact(f, pair2.length > 1))}</View> : null}
              </View>

              {s.loved.length ? (
                <View style={{ marginTop: spacing.xl }}>
                  <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 0.4, color: c.textMuted, marginBottom: spacing.xs }}>THE ONES YOU LOVED</Text>
                  <View style={{ gap: spacing.sm }}>
                    {s.loved.map((l) => (
                      <PressableScale key={l.id} onPress={() => void open(l)} accessibilityRole="link"
                        accessibilityLabel={`${l.title}${l.artist ? ` by ${l.artist}` : ''}. ${openLabel(l.provider)}`}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, padding: 8, borderRadius: radii.card, backgroundColor: c.surface, borderWidth: 1.5, borderColor: c.border }}>
                        <Artwork uri={l.art_url} size={48} radius={10} />
                        <View style={{ flex: 1 }}>
                          <Text maxFontSizeMultiplier={1.3} numberOfLines={1} style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{l.title}</Text>
                          <Text maxFontSizeMultiplier={1.3} numberOfLines={1} style={{ fontFamily: fonts.medium, fontSize: 13, color: c.textMuted }}>{[l.artist, l.sender_id === me ? 'You' : partnerFirst].filter(Boolean).join(' · ')}</Text>
                        </View>
                        <HeartIcon size={16} color={c.link} strokeWidth={2.4} fill={c.link} />
                      </PressableScale>
                    ))}
                  </View>
                </View>
              ) : null}

              <Hand style={{ fontSize: 26, lineHeight: 31, marginTop: spacing.xl }}>Here is to the next one.</Hand>
            </View>
          </Reveal>
        )}
      </ScrollView>
      {gate.sheet}
    </Screen>
  );
}
