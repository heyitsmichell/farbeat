// The ways into little videos from Today and Together. Both show nothing until videos are on for this couple.
import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Video } from 'lucide-react-native';
import { useAuth, useMyCouple } from '../../lib/AppProvider';
import { useT } from '../../i18n';
import { spokenSeconds, waitingVideos } from '../../lib/videoLogic';
import { useVideos, useVideoState } from '../../lib/videoSend';
import { PressableScale, StickerTile, TileIcon, TileText } from '../../ui';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii, spacing } from '../../theme/tokens';

/** `loading` lets Today wait, so the card never pushes the heart down under a finger. */
export function useWaitingVideos() {
  const me = useAuth().session?.user.id;
  const state = useVideoState();
  const on = state.data?.enabled === true;
  const videos = useVideos(on);
  return { on, waiting: on ? waitingVideos(videos.data, me) : [], loading: state.isLoading || (on && videos.isLoading) };
}

/** Today: something from them to watch. It waits quietly until it is opened. */
export function VideoWaitingCard() {
  const { c } = useTheme();
  const t = useT();
  const router = useRouter();
  const name = useMyCouple().data?.partner?.display_name ?? null;
  const { waiting } = useWaitingVideos();
  const first = waiting[0];
  if (!first) return null;
  const many = waiting.length > 1;
  const title = many
    ? name ? t('video.today.manyName', { name, count: waiting.length }) : t('video.today.manyThey', { count: waiting.length })
    : name ? t('video.today.oneName', { name }) : t('video.today.oneThey');
  const line = many ? t('video.today.whenever') : t('video.today.line', { length: t('video.play.seconds', { count: spokenSeconds(first.duration_ms) }) });
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, backgroundColor: c.surface, borderRadius: radii.card, borderWidth: 1.5, borderColor: c.border, padding: spacing.lg, marginBottom: spacing.md }}>
      <View accessible style={{ flexGrow: 1, flexShrink: 1, flexBasis: 180, gap: spacing.xs }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: c.link }}>{name ? t('video.today.newName', { name }) : t('video.today.newThey')}</Text>
        <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.text }}>{title}</Text>
        <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: c.textMuted }}>{line}</Text>
      </View>
      <PressableScale onPress={() => router.push((many ? '/video' : `/video/${first.id}`) as never)} haptic accessibilityLabel={`${t('video.today.watch')}. ${title}`}
        style={{ minHeight: 44, borderRadius: radii.pill, backgroundColor: c.primary, paddingHorizontal: 26, justifyContent: 'center' }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.onPrimary }}>{t('video.today.watch')}</Text>
      </PressableScale>
    </View>
  );
}

/** Together: the tile. */
export function LittleVideosTile() {
  const t = useT();
  const router = useRouter();
  const name = useMyCouple().data?.partner?.display_name ?? null;
  const { on, waiting } = useWaitingVideos();
  if (!on) return null;
  const line = waiting.length ? (name ? t('video.today.newName', { name }) : t('video.today.newThey')) : name ? t('video.tile.name', { name }) : t('video.tile.they');
  return (
    <PressableScale onPress={() => router.push('/video' as never)} haptic accessibilityRole="link" accessibilityLabel={`${t('video.title')}. ${line}`}>
      <StickerTile pastel="mint" style={{ minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: spacing.lg, paddingVertical: spacing.md }}>
        <TileIcon icon={Video} size={34} />
        <View style={{ flex: 1 }}>
          <TileText style={{ fontFamily: fonts.bold, fontSize: 17 }}>{t('video.title')}</TileText>
          <TileText style={{ fontFamily: fonts.medium, fontSize: 13 }}>{line}</TileText>
        </View>
      </StickerTile>
    </PressableScale>
  );
}
