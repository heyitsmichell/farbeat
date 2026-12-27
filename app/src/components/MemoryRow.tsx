// One memory in a single column: photo memories open, the other kinds are plain cards.
import { Image, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useT } from '../i18n';
import { dateLabel, type MemoryRow as Memory } from '../lib/memoriesApi';
import { Body, Card, PressableScale } from '../ui';
import { useTheme } from '../theme/useTheme';
import { radii, spacing } from '../theme/tokens';
import { useCheckedMedia } from '../lib/useSensitive';
import { SensitiveCover, useCoveredLabel } from './SensitiveCover';

export const memoryWhen = (m: Pick<Memory, 'milestone_date' | 'created_at'>): string =>
  dateLabel(m.milestone_date ?? m.created_at.slice(0, 10)).replace(/^Today, /, '');

/** What a memory without a photo is called. A date night saved without one is stored as a milestone too. */
export const memoryKindKey = (kind: string) => (kind === 'voice' ? 'memoryKind.voice' : 'memoryKind.milestone') as 'memoryKind.voice' | 'memoryKind.milestone';

export function MemoryRow({ item, uri }: { item: Memory; uri?: string }) {
  const { c } = useTheme();
  const router = useRouter();
  const t = useT();
  const media = useCheckedMedia(item.kind === 'photo' ? item.storage_path : null, uri);
  const coveredLabel = useCoveredLabel();
  const covered = media.state === 'covered';
  if (item.kind !== 'photo') {
    return (
      <Card>
        <Body muted>{`${t(memoryKindKey(item.kind))} \u00B7 ${memoryWhen(item)}`}</Body>
        <Body>{item.caption ?? ''}</Body>
      </Card>
    );
  }
  return (
    <PressableScale onPress={() => router.push({ pathname: '/memories/[id]', params: { id: item.id } } as never)} accessibilityLabel={covered ? coveredLabel : `Photo memory, ${memoryWhen(item)}${item.caption ? `, ${item.caption}` : ''}. Open`} accessibilityRole="link">
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <View style={{ width: 64, height: 64, borderRadius: radii.md, overflow: 'hidden', backgroundColor: c.glow }}>
            {covered ? <SensitiveCover size="small" /> : media.uri ? <Image source={{ uri: media.uri }} resizeMode="cover" accessibilityLabel={`Photo: ${item.caption ?? 'memory'}`} style={{ width: 64, height: 64 }} /> : null}
          </View>
          <View style={{ flex: 1 }}>
            {covered ? null : <Body muted>{`Photo · ${memoryWhen(item)}`}</Body>}
            <Body>{item.caption ?? ''}</Body>
            {covered ? <Body muted>{t('sensitive.row')}</Body> : null}
          </View>
        </View>
      </Card>
    </PressableScale>
  );
}
