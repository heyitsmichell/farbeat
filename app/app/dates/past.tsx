// The date nights we have had. Pro sees them; without Pro, how many there are and the offer.
import { useState } from 'react';
import { FlatList, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Image as ImageIcon } from 'lucide-react-native';
import { Body, Button, H1, PressableScale, Screen, StickerTile, TileText } from '../../src/ui';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { DateProSheet } from '../../src/components/dates/DateProSheet';
import { Tag } from '../../src/components/dates/KitCards';
import { QueryNotice } from '../../src/components/dates/Loading';
import { kitLook } from '../../src/components/dates/look';
import { dayText } from '../../src/components/visit/format';
import { PartnerImage, useCoveredState } from '../../src/components/SensitiveCover';
import { useT } from '../../src/i18n';
import { useDateNights, usePastDates } from '../../src/lib/datesHooks';
import { memoryIdForPhoto, memoryPhotoUrls } from '../../src/lib/memoriesApi';
import { useIsLive } from '../../src/lib/pro';
import { datePartsOf } from '../../src/lib/visitLogic';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii, spacing } from '../../src/theme/tokens';

export default function PastDates() {
  const { c } = useTheme();
  const t = useT();
  const router = useRouter();
  const q = usePastDates();
  const nights = useDateNights();
  const live = useIsLive();
  const hidden = useCoveredState();
  // A covered photo opens its memory, where "Show it" is. The list carries no memory id, so it is looked up.
  const openPhoto = async (path: string) => {
    const id = await memoryIdForPhoto(path).catch(() => null);
    if (id) router.push(`/memories/${id}` as never);
  };
  const [asked, setAsked] = useState(false);
  const pro = nights.data?.pro;
  const dates = q.data?.dates ?? [];
  const paths = dates.flatMap((d) => (d.storage_path ? [d.storage_path] : []));
  const photos = useQuery({ queryKey: ['date-photos', paths], queryFn: () => memoryPhotoUrls(paths), enabled: paths.length > 0, staleTime: 10 * 60_000 });
  const count = q.data?.count ?? 0;

  const header = (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <BackRow />
        {pro === false ? <Tag kind="pro" /> : null}
      </View>
      <H1>{t('dates.past.title')}</H1>
      {!q.data || q.isError ? <QueryNotice q={q} /> : null}
    </>
  );

  return (
    <Screen style={{ padding: 0 }}>
      <FlatList data={dates} keyExtractor={(d) => d.id} contentContainerStyle={{ padding: spacing.lg }} showsVerticalScrollIndicator={false}
        ListHeaderComponent={header}
        ListEmptyComponent={!q.data ? undefined : pro === false && count > 0 ? (
          <View style={{ gap: spacing.sm }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 18, color: c.text }}>{t('dates.past.count', { count })}</Text>
            <Body muted>{t('dates.past.offer')}</Body>
            <Button title={t('dates.past.see')} onPress={() => setAsked(true)} />
          </View>
        ) : <Body muted>{t('dates.past.empty')}</Body>}
        renderItem={({ item, index }) => {
          const kit = nights.data?.kits.find((k) => k.id === item.kit_id);
          const url = item.storage_path ? photos.data?.[item.storage_path] : undefined;
          return (
            <StickerTile pastel={kitLook(kit?.slug ?? null).pastel} style={{ padding: spacing.lg, gap: spacing.sm, marginBottom: spacing.xl, transform: [{ rotate: index % 2 ? '1deg' : '-1deg' }] }}>
              <TileText style={{ fontFamily: fonts.display, fontSize: 22 }}>{item.title}</TileText>
              <TileText style={{ fontFamily: fonts.bold, fontSize: 13 }}>{dayText(datePartsOf(new Date(item.started_at)))}</TileText>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                <View style={{ flex: 1 }}>
                  <TileText style={item.caption ? { fontFamily: fonts.hand, fontSize: 22 } : { fontFamily: fonts.medium, fontSize: 14 }}>
                    {item.caption ? `“${item.caption}”` : item.storage_path ? '' : t('dates.past.noPhoto')}
                  </TileText>
                </View>
                {item.storage_path ? (hidden.covered(item.storage_path) ? (
                  <PressableScale onPress={() => void openPhoto(item.storage_path!)} accessibilityRole="link" accessibilityLabel={hidden.label(item.storage_path, t('dates.past.photo'), item.title)} style={{ width: 72, height: 72, borderRadius: radii.sm, overflow: 'hidden' }}>
                    <PartnerImage path={item.storage_path} url={url} style={{ width: 72, height: 72 }} />
                  </PressableScale>
                ) : (
                  <View accessible accessibilityRole="image" accessibilityLabel={t('dates.past.photo')} style={{ width: 72, height: 72, borderRadius: radii.sm, backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
                    <PartnerImage path={item.storage_path} url={url} style={{ width: 72, height: 72 }} fallback={<ImageIcon size={24} color={c.textMuted} />} />
                  </View>
                )) : null}
              </View>
              {item.kit_id ? <Button title={t('dates.past.again')} variant="ghost" onPress={() => router.push(`/dates/${item.kit_id}` as never)} /> : null}
            </StickerTile>
          );
        }} />
      <DateProSheet visible={asked && !live && pro === false} onClose={() => setAsked(false)} />
    </Screen>
  );
}
