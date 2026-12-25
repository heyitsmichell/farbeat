// Our soundtrack: artwork tile, the Today card for a new song from the partner, and the open-link action.
import { useState } from 'react';
import { Image, Linking, Text, View } from 'react-native';
import { friendlyError } from '../lib/errors';
import { useAuth } from '../lib/AppProvider';
import { useSongActions, useSongs } from '../lib/phase1';
import { openLabel, songForToday, type SongRow } from '../lib/songs';
import { MusicNoteIcon } from './icons';
import { Card, PressableScale } from '../ui';
import { useTheme } from '../theme/useTheme';
import { fonts, radii, spacing } from '../theme/tokens';

export function Artwork({ uri, size, radius = 12 }: { uri: string | null; size: number; radius?: number }) {
  const { c } = useTheme();
  if (uri) return <Image source={{ uri }} style={{ width: size, height: size, borderRadius: radius }} accessibilityIgnoresInvertColors />;
  return (
    <View style={{ width: size, height: size, borderRadius: radius, backgroundColor: c.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
      <MusicNoteIcon size={Math.round(size * 0.4)} color={c.textMuted} />
    </View>
  );
}

/** Opens the song in the partner's music app (or the browser) and marks it opened when it was sent to me. */
export function useOpenSong() {
  const { session } = useAuth();
  const act = useSongActions();
  return async (s: SongRow) => {
    try { await Linking.openURL(s.url); } catch { return; }
    if (s.recipient_id === session?.user.id && !s.opened_at) void act.mark(s.id, 'opened').catch(() => {});
  };
}

export function SongCard({ partnerName }: { partnerName: string }) {
  const { c } = useTheme();
  const { session } = useAuth();
  const { songs } = useSongs();
  const act = useSongActions();
  const open = useOpenSong();
  const [err, setErr] = useState<string | null>(null);
  const s = songForToday(songs, session?.user.id);
  if (!s) return null;
  return (
    <Card style={{ gap: spacing.sm }}>
      <View style={{ flexDirection: 'row', gap: 14 }}>
        <Artwork uri={s.art_url} size={64} />
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.text }}>{`${partnerName} sent you a song`}</Text>
          <Text numberOfLines={1} style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.textMuted }}>{s.artist ? `${s.title} · ${s.artist}` : s.title}</Text>
          {s.note ? <Text numberOfLines={2} style={{ fontFamily: fonts.hand, fontSize: 22, lineHeight: 24, color: c.text }}>{s.note}</Text> : null}
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: spacing.sm }}>
        <PressableScale onPress={() => void open(s)} haptic accessibilityRole="button" accessibilityLabel={`${openLabel(s.provider)}: ${s.title}`} containerStyle={{ flex: 1 }}
          style={{ minHeight: 44, borderRadius: radii.pill, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.onPrimary }}>{openLabel(s.provider)}</Text>
        </PressableScale>
        <PressableScale onPress={() => { setErr(null); void act.mark(s.id, 'later').catch((e) => setErr(friendlyError(e))); }} accessibilityRole="button" accessibilityLabel="Later. It stays in Our soundtrack"
          style={{ minHeight: 44, borderRadius: radii.pill, backgroundColor: c.surface, borderWidth: 2, borderColor: c.border, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.link }}>Later</Text>
        </PressableScale>
      </View>
      {err ? <Text accessibilityLiveRegion="polite" style={{ fontFamily: fonts.medium, fontSize: 14, color: c.warning }}>{err}</Text> : null}
    </Card>
  );
}
