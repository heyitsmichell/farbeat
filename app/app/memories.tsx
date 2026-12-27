import { useState } from 'react';
import { FlatList, Text, View } from 'react-native';
import { Images } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useT } from '../src/i18n';
import { useMyCouple } from '../src/lib/AppProvider';
import { fetchMemoryList, memoryPhotoUrls } from '../src/lib/memoriesApi';
import { Body, Button, EmptyState, H1, LoadingSkeleton, PressableScale, Reveal, Screen, StickerTile } from '../src/ui';
import { BackRow } from '../src/components/PlaceholderScreen';
import { PausedBanner } from '../src/components/ProBits';
import { useAnchorTz } from '../src/lib/momentsHooks';
import { monthKey, monthName, recapMonth } from '../src/lib/recap';
import { CargoBoxIcon, HeartIcon } from '../src/components/icons';
import { TwoPane } from '../src/components/TwoPane';
import { MemoryDetailView } from '../src/components/MemoryDetailView';
import { useWindowClass } from '../src/lib/windowClass';
import { chunk } from '../src/lib/twoPane';
import { MemoryRow, memoryKindKey, memoryWhen } from '../src/components/MemoryRow';
import { VideoMemory } from '../src/components/video/VideoMemory';
import { withKeptVideos } from '../src/lib/videoLogic';
import { useVideos, useVideoState } from '../src/lib/videoSend';
import { PartnerImage, useCoveredState } from '../src/components/SensitiveCover';
import { useTheme } from '../src/theme/useTheme';
import { fonts, radii, spacing } from '../src/theme/tokens';
import { OFFLINE_TEXT, offlineNoData } from '../src/lib/queryState';

export default function Memories() {
  const { data: pair } = useMyCouple();
  const { c } = useTheme();
  const router = useRouter();
  const t = useT();
  // R15-14: expanded windows show a 3-column grid on the left and the selected memory on the right (no push).
  const expanded = useWindowClass().cls === 'expanded';
  const [picked, setPicked] = useState<string | null>(null);
  const hidden = useCoveredState();
  const tz = useAnchorTz();
  const rm = tz ? recapMonth(new Date(), tz) : null;
  const q = useQuery({ queryKey: ['memories', pair?.couple.id], queryFn: () => fetchMemoryList(pair!.couple.id), enabled: !!pair });
  const paths = (q.data ?? []).filter((m) => m.kind === 'photo' && m.storage_path).map((m) => m.storage_path as string);
  const thumbs = useQuery({ queryKey: ['memory-thumbs', paths.join('|')], queryFn: () => memoryPhotoUrls(paths), enabled: paths.length > 0, staleTime: 5 * 60_000 });
  const videosOn = useVideoState().data?.enabled === true;
  const videos = useVideos(videosOn).data;
  const items: any[] = withKeptVideos(q.data ?? [], (videosOn && videos) || []);
  const selId = items.find((m) => m.id === picked && m.kind === 'photo')?.id ?? items.find((m) => m.kind === 'photo')?.id ?? null;
  const left = (
    <>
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
        data={(expanded ? chunk(items, 3) : items) as any[]} keyExtractor={(m: any) => (expanded ? m.map((x: any) => x.id).join('|') : m.id)}
        ListEmptyComponent={q.isLoading ? <LoadingSkeleton /> : offlineNoData(q) ? <EmptyState icon={Images} text={OFFLINE_TEXT} /> : <EmptyState icon={Images} text="Your shared timeline will appear here. Memories always stay readable, even without Farbeat Pro." actionLabel="Add your first memory" onAction={() => router.push('/memories/add' as never)} />}
        renderItem={({ item, index }: { item: any; index: number }) => expanded ? (
          <Reveal index={index}>
            <View style={{ flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.sm }}>
              {[0, 1, 2].map((i) => {
                const g = item[i];
                if (!g) return <View key={i} style={{ flex: 1 }} />;
                if (g.video) return <VideoMemory key={g.id} video={g.video} square />;
                const on = g.id === selId;
                const uri = g.storage_path ? thumbs.data?.[g.storage_path] : undefined;
                return (
                  <PressableScale key={g.id} containerStyle={{ flex: 1 }} disabled={g.kind !== 'photo'} onPress={() => setPicked(g.id)} accessibilityRole="button" accessibilityState={{ selected: on }}
                    accessibilityLabel={g.kind === 'photo' ? hidden.label(g.storage_path, `Photo memory, ${memoryWhen(g)}${g.caption ? `, ${g.caption}` : ''}. Show`, g.caption) : `${t('memoryKind.a11y', { kind: t(memoryKindKey(g.kind)), when: memoryWhen(g) })}${g.caption ? `, ${g.caption}` : ''}`}>
                    <View style={{ aspectRatio: 1, borderRadius: radii.md, overflow: 'hidden', backgroundColor: c.glow, borderWidth: on ? 3 : 1.5, borderColor: on ? c.edgeRose : c.border, padding: g.kind === 'photo' ? 0 : spacing.sm }}>
                      {g.kind === 'photo' ? <PartnerImage path={g.storage_path} url={uri} resizeMode="cover" accessibilityLabel={`Photo: ${g.caption ?? 'memory'}`} style={{ width: '100%', height: '100%' }} /> : <Body muted>{g.caption ?? t(memoryKindKey(g.kind))}</Body>}
                    </View>
                  </PressableScale>
                );
              })}
            </View>
          </Reveal>
        ) : (
          <Reveal index={index}>
            {item.video ? <VideoMemory video={item.video} /> : <MemoryRow item={item} uri={item.storage_path ? thumbs.data?.[item.storage_path] : undefined} />}
          </Reveal>
        )} />
    </>
  );
  return (
    <Screen wide>
      {/* R15-22: the detail pane only appears once there is a photo memory to show; otherwise the list stays centred. */}
      <TwoPane showRight={expanded && selId != null} left={left} right={selId ? <MemoryDetailView key={selId} id={selId} embedded onDeleted={() => setPicked(null)} /> : null} />
    </Screen>
  );
}
