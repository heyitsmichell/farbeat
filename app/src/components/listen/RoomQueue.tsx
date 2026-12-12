import { useState } from 'react';
import { Image, ScrollView, Text, View } from 'react-native';
import { GripVertical } from 'lucide-react-native';
import { useQueryClient } from '@tanstack/react-query';
import { Body, Card, PressableScale } from '../../ui';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii, spacing } from '../../theme/tokens';
import { useT } from '../../i18n';
import { friendlyError } from '../../lib/errors';
import { passPick, queueMove, queueRemove } from '../../lib/listenApi';
import { useMyCouple } from '../../lib/AppProvider';
import { updateListenNextPick } from '../../lib/listenHooks';
import type { ListenQueueItem } from '../../lib/listen';

export function RoomQueue({ queue, nextPick, myId, partnerName, onChanged, onError }: { queue: ListenQueueItem[]; nextPick: string | null; myId: string; partnerName: string | null; onChanged: () => void; onError: (message: string) => void }) {
  const t = useT(); const { c } = useTheme();
  const queryClient = useQueryClient();
  const { data: pair } = useMyCouple();
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const act = async (fn: () => Promise<unknown>) => { try { await fn(); onChanged(); } catch (error) { onError(friendlyError(error)); } };
  const pass = () => act(async () => {
    const updatedNextPick = await passPick();
    if (pair?.couple.id) await updateListenNextPick(queryClient, pair.couple.id, updatedNextPick);
  });
  const turn = nextPick === myId
    ? t('listen.queueYourTurn')
    : nextPick
      ? t('listen.queuePartnerTurn', { name: partnerName ?? t('games.partnerTheyCap') }).toLocaleUpperCase()
      : t('listen.anyonePick').toLocaleUpperCase();
  return <View style={{ gap: spacing.md }}>
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
      <Text style={{ flex: 1, fontFamily: fonts.bold, fontSize: 12, letterSpacing: 0.6, color: c.textMuted }}>{t('listen.queueSectionTitle', { who: turn })}</Text>
      {nextPick === myId ? <PressableScale onPress={() => void pass()} accessibilityRole="button" accessibilityLabel={t('listen.passPick')} style={{ minHeight: 44, justifyContent: 'center', paddingLeft: spacing.sm }}><Text style={{ color: c.primary, fontFamily: fonts.bold, fontSize: 13 }}>{t('listen.passPick')}</Text></PressableScale> : null}
    </View>
    {queue.length ? <ScrollView nestedScrollEnabled contentContainerStyle={{ gap: spacing.sm }}>
      {queue.map((item, index) => {
        const isMenuOpen = openMenuId === item.id;
        const addedBy = item.added_by === myId ? t('listen.readyYou') : partnerName ?? t('games.partnerTheyCap');
        const thumbnail = item.thumb ?? `https://img.youtube.com/vi/${encodeURIComponent(item.video_id)}/hqdefault.jpg`;
        const action = (run: () => Promise<unknown>) => {
          setOpenMenuId(null);
          void act(run);
        };
        return <Card key={item.id} outline style={{ marginBottom: 0, padding: spacing.md, gap: spacing.xs }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
            <Image source={{ uri: thumbnail }} accessibilityLabel={t('listen.add.videoThumbnail')} style={{ width: 52, height: 52, borderRadius: radii.md, backgroundColor: c.glow }} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text numberOfLines={1} style={{ color: c.text, fontFamily: fonts.bold, fontSize: 15 }}>{item.title}</Text>
              <Text numberOfLines={2} style={{ color: c.textMuted, fontFamily: fonts.medium, fontSize: 12, lineHeight: 17 }}>
                {item.note ? `${addedBy} · ${t('listen.noteQuote', { note: item.note })}` : addedBy}
              </Text>
            </View>
            <PressableScale onPress={() => setOpenMenuId(isMenuOpen ? null : item.id)} accessibilityRole="button" accessibilityLabel={t('listen.queueMoreActions', { title: item.title })} accessibilityState={{ selected: isMenuOpen }} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
              <GripVertical size={21} color={c.textMuted} />
            </PressableScale>
          </View>
          {isMenuOpen ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
              {queue.length > 1 ? (
                <>
                  <PressableScale onPress={() => action(() => queueMove(item.id, index))} accessibilityRole="button" accessibilityLabel={t('listen.moveUp')} disabled={index === 0} style={{ minHeight: 44, paddingHorizontal: spacing.sm, justifyContent: 'center' }}><Text style={{ color: index === 0 ? c.textMuted : c.link, fontFamily: fonts.bold, fontSize: 13 }}>{t('listen.moveUp')}</Text></PressableScale>
                  <PressableScale onPress={() => action(() => queueMove(item.id, index + 2))} accessibilityRole="button" accessibilityLabel={t('listen.moveDown')} disabled={index === queue.length - 1} style={{ minHeight: 44, paddingHorizontal: spacing.sm, justifyContent: 'center' }}><Text style={{ color: index === queue.length - 1 ? c.textMuted : c.link, fontFamily: fonts.bold, fontSize: 13 }}>{t('listen.moveDown')}</Text></PressableScale>
                </>
              ) : null}
              {item.added_by === myId ? <PressableScale onPress={() => action(() => queueRemove(item.id))} accessibilityRole="button" accessibilityLabel={t('listen.remove')} style={{ minHeight: 44, paddingHorizontal: spacing.sm, justifyContent: 'center' }}><Text style={{ color: c.warning, fontFamily: fonts.bold, fontSize: 13 }}>{t('listen.remove')}</Text></PressableScale> : null}
            </View>
          ) : null}
        </Card>;
      })}
    </ScrollView> : <Body muted>{t('listen.queueEmpty')}</Body>}
  </View>;
}
