// Our soundtrack: every song you two sent each other, newest first. The latest from the partner sits on top.
import { useProGate } from '../src/components/ProMomentSheet';
import { ProChip } from '../src/components/ProBits';
import { Text, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useState } from 'react';
import { friendlyError } from '../src/lib/errors';
import { useAuth, useMyCouple } from '../src/lib/AppProvider';
import { useSongActions, useSongs } from '../src/lib/phase1';
import { openLabel, PROVIDER_LABEL, type SongRow } from '../src/lib/songs';
import { shortDate } from '../src/lib/proLogic';
import { Artwork, useOpenSong } from '../src/components/SongCard';
import { BackRow } from '../src/components/PlaceholderScreen';
import { HeartIcon } from '../src/components/icons';
import { useAnchorTz, useYearInSongsOffer } from '../src/lib/momentsHooks';
import { Body, Button, H1, LoadingSkeleton, PressableScale, Screen, StickerTile, TileText } from '../src/ui';
import { useTheme } from '../src/theme/useTheme';
import { fonts, radii, spacing } from '../src/theme/tokens';

export default function Soundtrack() {
  const { c } = useTheme();
  const router = useRouter();
  const { session } = useAuth();
  const me = session?.user.id;
  const { data: pair } = useMyCouple();
  const name = pair?.partner?.display_name ?? 'your person';
  const { songs, isLoading } = useSongs();
  const yearOffer = useYearInSongsOffer(useAnchorTz());
  const gate = useProGate();
  const act = useSongActions();
  const open = useOpenSong();
  const [err, setErr] = useState<string | null>(null);
  const top = songs.find((s) => s.recipient_id === me) ?? null;
  const rest = songs.filter((s) => s.id !== top?.id);
  const since = songs.length ? songs[songs.length - 1].created_at : null;
  const who = (s: SongRow) => (s.sender_id === me ? 'You' : name);

  return (
    <Screen>
      <BackRow />
      <H1>Our soundtrack</H1>
      {yearOffer != null ? (
        <PressableScale onPress={() => { if (gate.check('year_songs')) router.push({ pathname: '/year-in-songs', params: { y: String(yearOffer) } } as never); }} haptic accessibilityRole="link" accessibilityLabel={`${yearOffer} in songs${gate.pro ? '' : ', Farbeat Pro'}. Open your year`} containerStyle={{ marginTop: spacing.md }}>
          <StickerTile pastel="lavender" style={{ padding: spacing.md }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm }}>
              <TileText style={{ fontFamily: fonts.bold, fontSize: 18 }}>{`${yearOffer} in songs`}</TileText>
              {!gate.pro ? <ProChip /> : null}
            </View>
            <TileText style={{ fontFamily: fonts.medium, fontSize: 13 }}>Your year, one song at a time</TileText>
          </StickerTile>
        </PressableScale>
      ) : null}
      {songs.length ? <Body muted>{`${songs.length} ${songs.length === 1 ? 'song' : 'songs'} since ${shortDate(since!)}`}</Body> : null}

      {isLoading ? <LoadingSkeleton rows={3} /> : null}
      {!isLoading && !songs.length ? (
        <Body muted style={{ marginTop: spacing.md }}>{`No songs yet. Send ${name} one that reminds you of them, and it starts your soundtrack.`}</Body>
      ) : null}

      {top ? (
        <StickerTile pastel="lavender" style={{ marginTop: spacing.md, padding: spacing.md, gap: spacing.sm }}>
          <TileText style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 0.8 }}>{`${name.toUpperCase()} SENT YOU A SONG`}</TileText>
          <View style={{ flexDirection: 'row', gap: 14 }}>
            <Artwork uri={top.art_url} size={96} radius={16} />
            <View style={{ flex: 1 }}>
              <TileText style={{ fontFamily: fonts.bold, fontSize: 19 }}>{top.title}</TileText>
              {top.artist ? <TileText style={{ fontFamily: fonts.semibold, fontSize: 15 }}>{top.artist}</TileText> : null}
              {top.note ? <TileText style={{ fontFamily: fonts.hand, fontSize: 22, lineHeight: 24 }}>{top.note}</TileText> : null}
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            <PressableScale onPress={() => void open(top)} haptic accessibilityRole="button" accessibilityLabel={`${openLabel(top.provider)}: ${top.title}`} containerStyle={{ flex: 1 }}
              style={{ minHeight: 48, borderRadius: radii.pill, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.onPrimary }}>{openLabel(top.provider)}</Text>
            </PressableScale>
            <PressableScale onPress={() => { setErr(null); void act.mark(top.id, top.loved_at ? 'unloved' : 'loved').catch((e) => setErr(friendlyError(e))); }} haptic accessibilityRole="button"
              accessibilityLabel={top.loved_at ? 'Loved. Tap to undo' : 'Love it'} accessibilityState={{ selected: !!top.loved_at }}
              style={{ minHeight: 48, borderRadius: radii.pill, backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18, flexDirection: 'row', gap: 6 }}>
              <HeartIcon size={18} color={c.link} strokeWidth={2.4} fill={top.loved_at ? c.link : 'none'} />
              <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.link }}>{top.loved_at ? 'Loved' : 'Love'}</Text>
            </PressableScale>
          </View>
        </StickerTile>
      ) : null}
      {err ? <Text accessibilityLiveRegion="polite" style={{ fontFamily: fonts.medium, fontSize: 14, color: c.warning, marginTop: spacing.sm }}>{err}</Text> : null}

      <View style={{ gap: spacing.sm, marginTop: spacing.md }}>
        {rest.map((s) => (
          <PressableScale key={s.id} onPress={() => void open(s)} accessibilityRole="link"
            accessibilityLabel={`${s.title}${s.artist ? ` by ${s.artist}` : ''}. From ${who(s) === 'You' ? 'you' : name}, ${shortDate(s.created_at)}. ${openLabel(s.provider)}${s.loved_at ? '. Loved' : ''}`}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, padding: 8, borderRadius: radii.card, backgroundColor: c.surface, borderWidth: 1.5, borderColor: c.border }}>
            <Artwork uri={s.art_url} size={48} radius={10} />
            <View style={{ flex: 1 }}>
              <Text numberOfLines={1} style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{s.title}</Text>
              <Text numberOfLines={1} style={{ fontFamily: fonts.semibold, fontSize: 13, color: c.textMuted }}>{[s.artist, who(s), shortDate(s.created_at)].filter(Boolean).join(' · ')}</Text>
            </View>
            {s.loved_at ? <HeartIcon size={16} color={c.link} strokeWidth={2.4} fill={c.link} /> : null}
            <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: c.link, marginRight: 4 }}>{PROVIDER_LABEL[s.provider]}</Text>
          </PressableScale>
        ))}
      </View>

      <View style={{ marginTop: spacing.md, marginBottom: spacing.xl }}>
        <Button title="Send a song" onPress={() => router.push('/song-send' as Href)} />
      </View>
      {gate.sheet}
    </Screen>
  );
}
