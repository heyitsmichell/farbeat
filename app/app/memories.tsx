import { FlatList, Image, Text, View } from 'react-native';
import { Images } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useMyCouple } from '../src/lib/AppProvider';
import { dateLabel, fetchMemoryList, memoryPhotoUrls } from '../src/lib/memoriesApi';
import { Body, Button, Card, EmptyState, H1, LoadingSkeleton, PressableScale, Reveal, Screen, StickerTile } from '../src/ui';
import { BackRow } from '../src/components/PlaceholderScreen';
import { PausedBanner } from '../src/components/ProBits';
import { useAnchorTz } from '../src/lib/momentsHooks';
import { monthKey, monthName, recapMonth } from '../src/lib/recap';
import { CargoBoxIcon, HeartIcon } from '../src/components/icons';
import { useTheme } from '../src/theme/useTheme';
import { fonts, radii, spacing } from '../src/theme/tokens';

export default function Memories() {
  const { data: pair } = useMyCouple();
  const { c } = useTheme();
  const router = useRouter();
  const tz = useAnchorTz();
  const rm = tz ? recapMonth(new Date(), tz) : null;
  const q = useQuery({ queryKey: ['memories', pair?.couple.id], queryFn: () => fetchMemoryList(pair!.couple.id), enabled: !!pair });
  const paths = (q.data ?? []).filter((m) => m.kind === 'photo' && m.storage_path).map((m) => m.storage_path as string);
  const thumbs = useQuery({ queryKey: ['memory-thumbs', paths.join('|')], queryFn: () => memoryPhotoUrls(paths), enabled: paths.length > 0, staleTime: 5 * 60_000 });
  const when = (m: { milestone_date: string | null; created_at: string }) => dateLabel(m.milestone_date ?? m.created_at.slice(0, 10)).replace(/^Today, /, '');
  return (
    <Screen>
      <BackRow />
      <H1>Memories</H1>
      <PausedBanner id="memories" hasContent={(q.data ?? []).length > 0} />
      {rm ? (
        <PressableScale onPress={() => router.push({ pathname: '/recap', params: { m: monthKey(rm.year, rm.month0) } } as never)} haptic accessibilityLabel={`${monthName(rm.month0)}, together. Open your month`} accessibilityRole="link" containerStyle={{ marginBottom: spacing.md, transform: [{ rotate: '-0.8deg' }] }}>
          <StickerTile pastel="blush" style={{ minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }}>
            <HeartIcon size={28} color={c.text} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.text }}>{`${monthName(rm.month0)}, together`}</Text>
              <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: c.text }}>Your month, on one card</Text>
            </View>
          </StickerTile>
        </PressableScale>
      ) : null}
      <PressableScale onPress={() => router.push('/cargo' as never)} haptic accessibilityLabel="What the plane carried. Open the cargo shelf" accessibilityRole="link" containerStyle={{ marginBottom: spacing.md, transform: [{ rotate: '0.8deg' }] }}>
        <StickerTile pastel="sky" style={{ minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }}>
          <CargoBoxIcon size={28} color={c.text} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.text }}>What the plane carried</Text>
            <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: c.text }}>Small things picked up along the way</Text>
          </View>
        </StickerTile>
      </PressableScale>
      <Button title="Add a memory" onPress={() => router.push('/memories/add' as never)} />
      <FlatList
        data={q.data ?? []} keyExtractor={(m) => m.id}
        ListEmptyComponent={q.isLoading ? <LoadingSkeleton /> : <EmptyState icon={Images} text="Your shared timeline will appear here. Memories always stay readable, even without Farbeat Pro." actionLabel="Add your first memory" onAction={() => router.push('/memories/add' as never)} />}
        renderItem={({ item, index }) => (
          <Reveal index={index}>
            {item.kind === 'photo' ? (
              <PressableScale onPress={() => router.push({ pathname: '/memories/[id]', params: { id: item.id } } as never)} accessibilityLabel={`Photo memory, ${when(item)}${item.caption ? `, ${item.caption}` : ''}. Open`} accessibilityRole="link">
                <Card>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                    <View style={{ width: 64, height: 64, borderRadius: radii.md, overflow: 'hidden', backgroundColor: c.glow }}>
                      {item.storage_path && thumbs.data?.[item.storage_path] ? <Image source={{ uri: thumbs.data[item.storage_path] }} resizeMode="cover" accessibilityLabel={`Photo: ${item.caption ?? 'memory'}`} style={{ width: 64, height: 64 }} /> : null}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Body muted>{`Photo · ${when(item)}`}</Body>
                      <Body>{item.caption ?? ''}</Body>
                    </View>
                  </View>
                </Card>
              </PressableScale>
            ) : (
              <Card>
                <Body muted>{`${item.kind} \u00B7 ${new Date(item.milestone_date ?? item.created_at).toLocaleDateString()}`}</Body>
                <Body>{item.caption ?? ''}</Body>
              </Card>
            )}
          </Reveal>
        )} />
    </Screen>
  );
}
