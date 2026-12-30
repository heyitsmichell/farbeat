// Little videos: what is still on this phone, then what you two sent. No counts and no gaps.
import { useState } from 'react';
import { Alert, FlatList, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth, useMyCouple } from '../../src/lib/AppProvider';
import { useT } from '../../src/i18n';
import { friendlyError } from '../../src/lib/errors';
import { clock, endingSoon, spokenSeconds, spokenSentences, type VideoRow } from '../../src/lib/videoLogic';
import { useOutbox, useVideos, useVideoState } from '../../src/lib/videoSend';
import type { VideoDraft } from '../../src/lib/videoOutbox';
import { useKeepAndSave } from '../../src/lib/videoWatch';
import { KeepLimitSheet } from '../../src/components/video/KeepLimitSheet';
import { useTick } from '../../src/lib/togetherHooks';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii, spacing } from '../../src/theme/tokens';
import { Body, Button, Card, H1, LoadingSkeleton, PressableScale, Screen } from '../../src/ui';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { Mochi } from '../../src/components/Mochi';
import { useMochiColours } from '../../src/lib/mochiColours';

export default function LittleVideos() {
  const { me: mochiMe, them: mochiThem } = useMochiColours();
  const { c, mode } = useTheme();
  const t = useT();
  const router = useRouter();
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const name = pair?.partner?.display_name ?? null;
  const me = session?.user.id;
  const now = new Date(useTick(60_000));
  const state = useVideoState();
  const on = state.data?.enabled === true;
  const videos = useVideos(on);
  const { box, drafts, progress } = useOutbox();
  const [err, setErr] = useState<string | null>(null);
  const { busy, news, limit, setLimit, keep, save } = useKeepAndSave();
  const day = (iso: string) => { const d = new Date(iso); return d.toDateString() === now.toDateString() ? t('video.list.today') : d.toLocaleDateString('en', { month: 'short', day: 'numeric' }); };

  if (state.data && !on) return <Screen><BackRow /><H1>{t('video.title')}</H1><Body style={{ marginTop: spacing.xl, textAlign: 'center' }}>{t('video.list.off')}</Body></Screen>;

  const line = (text: string, color: string = c.textMuted) => <Text style={{ fontFamily: fonts.semibold, fontSize: 13, lineHeight: 18, color }}>{text}</Text>;
  const small = (title: string, onPress: () => void, plain = false) => (
    <PressableScale onPress={onPress} accessibilityLabel={title} style={{ minHeight: 44, borderRadius: radii.pill, paddingHorizontal: 20, justifyContent: 'center', borderWidth: plain ? 0 : 1.5, borderColor: c.border, backgroundColor: plain ? 'transparent' : c.surface }}>
      <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.link }}>{title}</Text>
    </PressableScale>
  );
  const row = (key: string, mine: boolean, note: string, ms: number, at: string, status: React.ReactNode, actions?: React.ReactNode, open?: { label: string; go: () => void }) => {
    const inside = <>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: 64, height: 64, borderRadius: 14, backgroundColor: mode === 'light' ? '#DCCBFF' : c.lavenderTint, alignItems: 'center', justifyContent: 'center' }}><Mochi mood="happy" color={mine ? mochiMe : mochiThem} size={38} still /></View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text numberOfLines={2} style={{ fontFamily: fonts.hand, fontSize: 21, lineHeight: 25, color: c.text }}>{note || t('video.list.noNote')}</Text>
        <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: c.text }}>{`${mine ? t('video.list.you') : name ?? t('video.list.them')} · ${clock(ms)} · ${day(at)}`}</Text>
        {status}
      </View>
    </>;
    const line1 = { flexDirection: 'row', gap: 14, alignItems: 'center' } as const;
    // The buttons sit outside the part that opens the video, so a screen reader can reach each of them.
    return (
      <Card key={key} style={{ marginBottom: 0 }}>
        {open ? <PressableScale onPress={open.go} accessibilityLabel={open.label} style={line1}>{inside}</PressableScale> : <View accessible style={line1}>{inside}</View>}
        {actions ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10, marginLeft: 78 }}>{actions}</View> : null}
      </Card>
    );
  };
  const send = async (d: VideoDraft) => {
    if (!box) return;
    setErr(null);
    const limited = !d.replyTo && state.data && !state.data.can_send;
    const r = limited ? 'limit' : await box.send(d.id);
    if (r === 'limit') setErr(friendlyError('VIDEO_LIMIT'));
    if (r === 'paused') setErr(friendlyError('VIDEO_PAUSED'));
  };
  const remove = (d: VideoDraft) => Alert.alert(t('video.list.removeTitle'), t('video.list.removeBody'), [{ text: t('video.notNow'), style: 'cancel' }, { text: t('video.list.remove'), style: 'destructive', onPress: () => box?.remove(d.id) }]);
  const draftRow = (d: VideoDraft) => {
    const p = progress[d.id];
    const status = d.state === 'sending'
      ? <>{line(p == null ? t('video.list.ready') : t('video.list.way', { percent: Math.round(p * 100) }))}{p == null ? null : <View style={{ height: 6, borderRadius: 3, backgroundColor: c.border, marginTop: 6, overflow: 'hidden' }}><View style={{ height: 6, width: `${Math.round(p * 100)}%`, backgroundColor: c.primary }} /></View>}</>
      : line(d.state === 'waiting' ? t(d.wifiOnly ? 'video.list.waitWifi' : 'video.list.wait') : d.state === 'failed' ? t('video.list.failed') : t('video.list.kept'));
    const actions = d.state === 'sending' ? null
      : d.state === 'waiting' ? small(t(d.wifiOnly ? 'video.list.anyNet' : 'video.list.wifi'), () => box?.setWifiOnly(d.id, !d.wifiOnly))
        : <>{small(d.state === 'failed' ? t('video.list.retry') : name ? t('video.review.sendName', { name }) : t('video.review.sendThey'), () => void send(d))}{small(t('video.list.remove'), () => remove(d), true)}</>;
    return row(d.id, true, d.note, d.ms, d.at, status, actions);
  };
  const videoRow = (v: VideoRow) => {
    const mine = v.sender_id === me;
    const end = v.kept ? null : endingSoon(v.ends_at, now);
    const statusText = v.kept ? t('video.list.inMemories')
      : end ? t('video.list.until', { day: end.toLocaleDateString('en', { weekday: 'long' }) })
        : mine && v.watched ? t(v.hearted ? 'video.list.heart' : 'video.list.watched')
          : !mine && !v.watched ? t('video.list.newOne') : null;
    const status = statusText ? line(statusText, v.kept ? (mode === 'light' ? '#2F6B4F' : '#A9D9BC') : end ? c.warning : mine ? c.textMuted : c.link) : null;
    const word = news?.id === v.id ? line(news.text, news.bad ? c.danger : c.text) : null;
    const actions = end ? <>
      {small(t(busy === 'keep' ? 'video.play.keeping' : 'video.list.keep'), () => void keep(v))}
      {mine || v.can_save ? small(t(busy === 'save' ? 'video.play.saving' : 'video.play.save'), () => void save(v)) : null}
    </> : undefined;
    const label = spokenSentences([mine ? t('video.list.you') : name ?? t('video.list.them'), t('video.play.seconds', { count: spokenSeconds(v.duration_ms) }), day(v.created_at), v.note, statusText, news?.id === v.id ? news.text : null]);
    return row(v.id, mine, v.note ?? '', v.duration_ms, v.created_at, <>{status}{word}</>, actions, { label, go: () => router.push(`/video/${v.id}` as never) });
  };

  const sent = (videos.data ?? []).filter((v) => !drafts.some((d) => d.id === v.id));
  const items = [...drafts.map((d) => ({ key: d.id, node: () => draftRow(d) })), ...sent.map((v) => ({ key: v.id, node: () => videoRow(v) }))];
  const loading = !items.length && (state.isPending || videos.isPending) && !state.isError && !videos.isError;
  return (
    <Screen>
      <BackRow />
      <H1 style={{ marginBottom: spacing.md }}>{t('video.title')}</H1>
      <FlatList data={items} keyExtractor={(i) => i.key} renderItem={({ item }) => item.node()} extraData={[progress, now, name, mode, busy, news]} style={{ flex: 1 }} contentContainerStyle={{ gap: spacing.md, paddingBottom: spacing.md, flexGrow: 1 }} showsVerticalScrollIndicator={false}
        ListEmptyComponent={loading ? <LoadingSkeleton rows={3} /> : state.isError || videos.isError ? (
          <View style={{ gap: spacing.md, marginTop: spacing.xl }}><Body style={{ textAlign: 'center' }}>{t('video.list.loadError')}</Body><Button title={t('video.record.tryAgain')} variant="ghost" onPress={() => { void state.refetch(); void videos.refetch(); }} /></View>
        ) : (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md }}>
            <Mochi mood="happy" size={110} />
            <Text accessibilityRole="header" maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.display, fontSize: 26, color: c.text, textAlign: 'center' }}>{t('video.list.emptyTitle')}</Text>
            <Body muted style={{ textAlign: 'center' }}>{name ? t('video.list.emptyName', { name }) : t('video.list.emptyThey')}</Body>
          </View>
        )}
        ListFooterComponent={items.length ? <Text style={{ fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, color: c.textMuted, textAlign: 'center' }}>{t('video.list.foot')}</Text> : undefined} />
      {err ? <Text accessibilityRole="alert" style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.danger, textAlign: 'center', marginBottom: spacing.sm }}>{err}</Text> : null}
      <Button title={t('video.list.button')} onPress={() => router.push('/video/record' as never)} />
      <KeepLimitSheet video={limit} canSave={!!limit && (limit.sender_id === me || limit.can_save)} onClose={() => setLimit(null)} onSave={(v) => void save(v)} />
    </Screen>
  );
}
