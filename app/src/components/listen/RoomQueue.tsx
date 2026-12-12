import { ScrollView, Text, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { Body, Button, Card, H1 } from '../../ui';
import { useTheme } from '../../theme/useTheme';
import { fonts, spacing } from '../../theme/tokens';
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
  const act = async (fn: () => Promise<unknown>) => { try { await fn(); onChanged(); } catch (error) { onError(friendlyError(error)); } };
  const pass = () => act(async () => {
    const updatedNextPick = await passPick();
    if (pair?.couple.id) await updateListenNextPick(queryClient, pair.couple.id, updatedNextPick);
  });
  const who = nextPick === myId ? t('listen.yourPick') : nextPick ? (partnerName ? t('listen.partnerPick', { name: partnerName }) : t('listen.partnerPickUnnamed')) : t('listen.anyonePick');
  return <View style={{ gap: spacing.md }}>
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><H1>{t('listen.queueTitle')}</H1><Body muted>{who}</Body></View>
    {queue.length ? <ScrollView nestedScrollEnabled contentContainerStyle={{ gap: spacing.sm }}>
      {queue.map((item, index) => <Card key={item.id} quiet style={{ marginBottom: 0, gap: spacing.xs }}>
        <Text style={{ color: c.text, fontFamily: fonts.bold, fontSize: 16 }}>{item.title}</Text>
        {item.note ? <Body muted>{t('listen.noteQuote', { note: item.note })}</Body> : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
          {queue.length > 1 ? (
            <>
              <Button title={t('listen.moveUp')} variant="ghost" disabled={index === 0} onPress={() => void act(() => queueMove(item.id, index))} />
              <Button title={t('listen.moveDown')} variant="ghost" disabled={index === queue.length - 1} onPress={() => void act(() => queueMove(item.id, index + 2))} />
            </>
          ) : null}
          {item.added_by === myId ? <Button title={t('listen.remove')} variant="ghost" onPress={() => void act(() => queueRemove(item.id))} /> : null}
        </View>
      </Card>)}
    </ScrollView> : <Body muted>{t('listen.queueEmpty')}</Body>}
    <Button title={t('listen.passPick')} variant="ghost" onPress={() => void pass()} />
  </View>;
}
