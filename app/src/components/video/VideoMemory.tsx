// A kept little video among the Memories: the drawn cover, never a still, and it opens the player. Figma 212:11213.
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Play } from 'lucide-react-native';
import { useAuth, useMyCouple } from '../../lib/AppProvider';
import { useT } from '../../i18n';
import { dateLabel } from '../../lib/memoriesApi';
import { clock, spokenSeconds, type VideoRow } from '../../lib/videoLogic';
import { Body, Card, PressableScale } from '../../ui';
import { useTheme } from '../../theme/useTheme';
import { radii, spacing } from '../../theme/tokens';
import { Mochi } from '../Mochi';
import { useMochiColours } from '../../lib/mochiColours';

export function VideoMemory({ video, square }: { video: VideoRow; square?: boolean }) {
  const { me: mochiMe, them: mochiThem, meWear, themWear } = useMochiColours();
  const { c, mode } = useTheme();
  const t = useT();
  const router = useRouter();
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const mine = video.sender_id === session?.user.id;
  const day = new Date(video.created_at);
  const when = dateLabel(`${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`).replace(/^Today, /, '');
  const label = t('video.memory.open', { who: mine ? t('video.list.you') : pair?.partner?.display_name || t('video.list.them'), length: t('video.play.seconds', { count: spokenSeconds(video.duration_ms) }), when, note: video.note ?? '' });
  const cover = (
    <View style={{ width: square ? '100%' : 64, height: square ? '100%' : 64, borderRadius: square ? 0 : radii.md, overflow: 'hidden', backgroundColor: mode === 'light' ? '#DCCBFF' : c.lavenderTint, alignItems: 'center', justifyContent: 'center' }}>
      <Mochi mood="happy" still color={mine ? mochiMe : mochiThem} wear={mine ? meWear : themWear} size={square ? 72 : 46} />
      <View style={{ position: 'absolute', right: 4, bottom: 4, width: 22, height: 22, borderRadius: 11, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' }}><Play size={11} color="#C2456A" fill="#C2456A" /></View>
    </View>
  );
  const go = () => router.push(`/video/${video.id}` as never);
  if (square) {
    return (
      <PressableScale containerStyle={{ flex: 1 }} onPress={go} accessibilityLabel={label}>
        <View style={{ aspectRatio: 1, borderRadius: radii.md, overflow: 'hidden', borderWidth: 1.5, borderColor: c.border }}>{cover}</View>
      </PressableScale>
    );
  }
  return (
    <PressableScale onPress={go} accessibilityLabel={label}>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          {cover}
          <View style={{ flex: 1 }}>
            <Body muted>{t('video.memory.line', { time: clock(video.duration_ms), when })}</Body>
            <Body>{video.note || t('video.list.noNote')}</Body>
          </View>
        </View>
      </Card>
    </PressableScale>
  );
}
