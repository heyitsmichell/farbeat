// The player. A drawn cover first, then the video, then calm answers: a heart, a note, or one back. Figma 204:525, 204:556, 204:2246.
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { AccessibilityInfo, ActivityIndicator, Linking, ScrollView, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useFocusEffect, useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { AppStatusBar } from '../../src/components/AppStatusBar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useEventListener } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import { Download, Ellipsis, Flag, Heart, Pencil, Play, RotateCcw, Trash2, Video, Volume2, VolumeX, X } from 'lucide-react-native';
import { useAuth, useMyCouple } from '../../src/lib/AppProvider';
import { useT } from '../../src/i18n';
import { friendlyError } from '../../src/lib/errors';
import { goBack } from '../../src/lib/goBack';
import { openAppSettings } from '../../src/lib/permissions';
import { useTopWhenLocked } from '../../src/lib/useTopWhenLocked';
import { useRepaintFrame } from '../../src/lib/useRepaintFrame';
import { clock, endDay, NOTE_MAX, SIDE_PAD, spokenSeconds } from '../../src/lib/videoLogic';
import { useVideos } from '../../src/lib/videoSend';
import { answerVideo, deleteForBoth, heartVideo, markWatched, removeForMe, useKeepAndSave, useRefreshVideos, videoUrl } from '../../src/lib/videoWatch';
import { haptics } from '../../src/theme/haptics';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii, spacing } from '../../src/theme/tokens';
import { Body, Button, PressableScale } from '../../src/ui';
import { DARK, DarkButton } from '../../src/components/video/Dark';
import { KeepLimitSheet } from '../../src/components/video/KeepLimitSheet';
import { VideoCover } from '../../src/components/video/VideoCover';
import { pictureSize, useVideoLayout, VideoStage } from '../../src/components/video/VideoStage';
import { ReportSheet } from '../../src/components/safety/ReportSheet';
import { Sheet } from '../../src/components/visit/Sheet';
import { HELP_URL, SensitiveCover } from '../../src/components/SensitiveCover';
import { useCheckedMedia } from '../../src/lib/useSensitive';

type Phase = 'cover' | 'loading' | 'playing' | 'paused' | 'ended' | 'error';
type Kind = 'more' | 'note' | 'delete' | 'remove';
const LOAD_LIMIT_MS = 25_000;

export default function WatchVideo() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Player key={id} id={id} />;
}

function Player({ id }: { id: string }) {
  const { c } = useTheme();
  const t = useT();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused(); // a covered page must not keep the status bar light
  const { height, fontScale } = useWindowDimensions();
  const layout = useVideoLayout();
  const side = layout.kind === 'side';
  const table = layout.kind === 'table';
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const name = pair?.partner?.display_name ?? null;
  const videos = useVideos();
  const refresh = useRefreshVideos();
  const row = videos.data?.find((x) => x.id === id) ?? null;
  // While its own delete menu slides away the page must stay as it is, even though the list already lost the video.
  const held = useRef(row);
  if (row) held.current = row;
  const leaving = useRef(false);
  const v = row ?? (leaving.current ? held.current : null);
  const mine = !!v && v.sender_id === session?.user.id;
  const canSave = !!v && (mine || v.can_save);

  const [phase, setPhase] = useState<Phase>('cover');
  const [started, setStarted] = useState(false); // the picture has been on screen, so the cover stays away
  const [muted, setMuted] = useState(false);
  const [at, setAt] = useState(0);
  const [sheet, setSheet] = useState<Kind | null>(null);
  const [reporting, setReporting] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ks = useKeepAndSave();
  const news = ks.news?.id === id ? ks.news : null;

  // Received videos are copied to the phone and checked first; until then no player view and no play.
  const media = useCheckedMedia(v?.storage_path, v ? () => videoUrl(v.storage_path) : null, 'video', mine);
  const blocked = media.state !== 'clear';
  const covered = media.state === 'covered';

  const player = useVideoPlayer(null, (p) => { p.timeUpdateEventInterval = 0.25; });
  useRepaintFrame(player, layout.kind);
  const outer = useRef<ComponentRef<typeof ScrollView>>(null);
  useTopWhenLocked(layout.kind !== 'column', outer);
  const run = useRef({ wants: false, ready: false, marked: false, gone: false, turn: 0 });
  useEffect(() => { const r = run.current; r.gone = false; return () => { r.gone = true; }; }, []);

  const mark = useCallback(() => {
    if (!v || mine || v.watched || run.current.marked) return;
    run.current.marked = true;
    markWatched(id).then(refresh, () => { run.current.marked = false; }); // tried again when it ends
  }, [v, mine, id, refresh]);
  const fail = useCallback(() => { run.current.wants = false; run.current.ready = false; setPhase('error'); }, []);

  useEventListener(player, 'statusChange', ({ status }) => { if (status === 'error' && run.current.wants) fail(); });
  useEventListener(player, 'playingChange', ({ isPlaying }) => {
    if (isPlaying) { run.current.ready = true; setStarted(true); setPhase('playing'); mark(); }
    else setPhase((p) => (p === 'playing' ? 'paused' : p));
  });
  useEventListener(player, 'timeUpdate', ({ currentTime }) => setAt(currentTime * 1000));
  // Android's empty player says it ended as soon as the page opens: only a video that has played can end.
  useEventListener(player, 'playToEnd', () => { if (!run.current.ready) return; mark(); setPhase('ended'); AccessibilityInfo.announceForAccessibility(t('video.play.ended')); });
  useEffect(() => {
    if (phase !== 'loading') return;
    const slow = setTimeout(fail, LOAD_LIMIT_MS);
    return () => clearTimeout(slow);
  }, [phase, fail]);

  const pause = useCallback(() => {
    run.current.wants = false;
    setPhase((p) => (p === 'loading' ? (run.current.ready ? 'paused' : 'cover') : p));
    try { player.pause(); } catch { /* released with the page */ }
  }, [player]);
  useFocusEffect(useCallback(() => () => pause(), [pause]));
  useEffect(() => { if (blocked) pause(); }, [blocked, pause]);

  const play = async (silent: boolean) => {
    if (!v || blocked) return;
    const turn = ++run.current.turn;
    run.current.wants = true;
    setErr(null); ks.setNews(null);
    try {
      player.muted = silent; setMuted(silent);
      if (!run.current.ready) {
        setPhase('loading');
        const uri = media.local ?? await videoUrl(v.storage_path);
        if (run.current.gone || turn !== run.current.turn) return;
        await player.replaceAsync({ uri });
        if (run.current.gone || turn !== run.current.turn) return;
      }
      if (!run.current.wants) return;
      if (phase === 'ended') player.replay();
      player.play();
    } catch { if (!run.current.gone && turn === run.current.turn) fail(); }
  };
  const sound = () => { const m = !muted; player.muted = m; setMuted(m); };

  // The page and other menus may only come once a sheet has slid away (QA-P1-179).
  const next = useRef<(() => void) | null>(null);
  const closeThen = (f: () => void) => { next.current = f; setSheet(null); };
  const onClosed = () => { const f = next.current; next.current = null; f?.(); };
  const openMore = () => { pause(); setSheet('more'); }; // also stops one still loading from starting behind the menu
  const act = async (f: () => Promise<void>, done: () => void) => { // refreshes when it worked
    if (busy) return;
    setBusy(true); setErr(null);
    try { await f(); done(); refresh(); } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  };
  const [heart, setHeart] = useState<boolean | null>(null); // shown right away, then the server's answer
  const hearted = heart ?? v?.hearted ?? false;
  const toggleHeart = () => {
    if (busy) return; // act() would skip it, and the heart would show what was never sent
    const on = !hearted;
    setHeart(on); haptics.select();
    void act(() => heartVideo(id, on).catch((e) => { setHeart(null); throw e; }), () => {});
  };
  const end = (f: () => Promise<void>) => {
    pause(); leaving.current = true;
    void act(() => f().catch((e) => { leaving.current = false; throw e; }), () => closeThen(goBack));
  };

  const round = (Icon: typeof X, label: string, onPress: () => void) => (
    <PressableScale onPress={onPress} accessibilityLabel={label} style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: DARK.button, alignItems: 'center', justifyContent: 'center' }}><Icon size={20} color={DARK.text} strokeWidth={2.6} /></PressableScale>
  );
  const text = (s: string, o: { bold?: boolean; size?: number; color?: string } = {}) => (
    <Text maxFontSizeMultiplier={1.8} style={{ fontFamily: o.bold ? fonts.bold : fonts.medium, fontSize: o.size ?? 14, lineHeight: (o.size ?? 14) + 6, color: o.color ?? (o.bold ? DARK.text : DARK.muted), textAlign: 'center' }}>{s}</Text>
  );
  const page = (children: React.ReactNode, more = false) => (
    <View style={{ flex: 1, backgroundColor: DARK.bg, paddingTop: table ? 0 : insets.top + 16, paddingLeft: insets.left, paddingRight: insets.right }}>
      {focused ? <AppStatusBar style="light" /> : null}
      <View style={{ width: '100%', maxWidth: side || table ? undefined : 560, alignSelf: 'center', flex: 1 }}>
        <View pointerEvents="box-none" style={[{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: side ? SIDE_PAD : 20, marginBottom: 16 },
          table ? { position: 'absolute', top: insets.top + 16, left: 0, right: 0, zIndex: 1 } : null]}>
          {round(X, t('video.close'), goBack)}
          {more ? round(Ellipsis, t('video.play.more'), openMore) : null}
        </View>
        <ScrollView ref={outer} scrollEnabled={!side && !table} showsVerticalScrollIndicator={false}
          contentContainerStyle={table ? { flex: 1, paddingBottom: insets.bottom } : { ...(side ? { flex: 1 } : { flexGrow: 1 }), paddingHorizontal: side ? SIDE_PAD : 20, paddingBottom: Math.max(insets.bottom, 16) + 8, gap: spacing.md }}>{children}</ScrollView>
      </View>
    </View>
  );

  if (!v) {
    const wait = videos.isPending && !videos.isError;
    return page(
      <View style={{ flex: 1, justifyContent: 'center', gap: spacing.lg }}>
        {wait ? <ActivityIndicator color={DARK.text} accessibilityLabel={t('video.play.loading')} /> : <>
          {text(videos.data && !videos.isError ? t('video.play.gone') : t('video.play.cantLoad'), { bold: true, size: 16 })}
          {videos.isError || !videos.data ? <DarkButton title={t('video.record.tryAgain')} onPress={() => void videos.refetch()} /> : <DarkButton title={t('video.close')} onPress={() => goBack()} />}
        </>}
      </View>,
    );
  }

  const big = fontScale > 1.3;
  const from = mine ? (name ? t('video.play.toName', { name }) : t('video.play.toThey')) : name ? t('video.play.fromName', { name }) : t('video.play.fromThey');
  const seen = v.watched || started;
  const stay = v.kept ? t('video.play.inMemories')
    : !seen ? (mine ? (name ? t('video.review.staysName', { name }) : t('video.review.staysThey')) : t('video.play.stays'))
      : v.ends_at && v.watched ? t('video.play.until', { day: endDay(v.ends_at) }) : null;
  const tile = (Icon: typeof X, label: string, onPress: () => void, o: { on?: boolean; a11y?: string } = {}) => (
    <PressableScale onPress={onPress} accessibilityLabel={o.a11y ?? label} accessibilityState={o.on == null ? undefined : { selected: o.on }} containerStyle={{ flex: big ? undefined : 1 }}
      style={{ minHeight: big ? 56 : 92, borderRadius: radii.card, backgroundColor: DARK.button, alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 6, paddingVertical: 8, flexDirection: big ? 'row' : 'column' }}>
      <Icon size={24} color={o.on ? DARK.bar : DARK.text} fill={o.on ? DARK.bar : 'none'} strokeWidth={2.2} />
      <Text maxFontSizeMultiplier={1.8} style={{ fontFamily: fonts.bold, fontSize: 14, color: DARK.text, textAlign: 'center' }}>{label}</Text>
    </PressableScale>
  );
  const pill = (title: string, onPress: () => void) => <View style={{ flex: big ? undefined : 1 }}><DarkButton title={title} onPress={onPress} /></View>;
  const menuRow = (Icon: typeof X, label: string, onPress: () => void) => (
    <PressableScale key={label} onPress={onPress} accessibilityLabel={label} style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: radii.md, backgroundColor: c.glow, paddingHorizontal: 16, paddingVertical: 8 }}>
      <Icon size={22} color={c.text} strokeWidth={2.2} /><Text maxFontSizeMultiplier={1.8} style={{ flex: 1, fontFamily: fonts.bold, fontSize: 16, color: c.text }}>{label}</Text>
    </PressableScale>
  );
  const pictureHeight = Math.max(220, Math.min(height * 0.45, 460));
  const onPicture = phase === 'playing' || phase === 'paused' || phase === 'ended';
  const tapPicture = () => (phase === 'playing' ? pause() : void play(muted));

  return (
    <>
      {page(<VideoStage layout={layout} tableHeight={layout.kind === 'table' ? layout.top : 0} sideStyle={{ justifyContent: 'center' }} picture={
        covered ? <View style={{ ...pictureSize(layout, pictureHeight), height: undefined, minHeight: pictureHeight }}><SensitiveCover size="video" /></View> :
        <View style={{ ...pictureSize(layout, pictureHeight), borderRadius: table ? 0 : 28, overflow: 'hidden', backgroundColor: DARK.chipSolid }}>
          {blocked ? null : <VideoView allowsVideoFrameAnalysis={false} player={player} style={{ flex: 1 }} contentFit="contain" nativeControls={false} allowsPictureInPicture={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />}
          {started && !blocked ? null : <VideoCover mine={mine} />}
          {onPicture && !blocked ? (
            <PressableScale onPress={tapPicture} accessibilityLabel={t(phase === 'playing' ? 'video.review.pause' : phase === 'ended' ? 'video.play.again' : 'video.play.play')}
              containerStyle={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              {phase === 'playing' ? null : (
                <View style={{ minHeight: 48, borderRadius: radii.pill, backgroundColor: 'rgba(255,255,255,0.94)', flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 20 }}>
                  {phase === 'ended' ? <RotateCcw size={20} color="#A8335A" strokeWidth={2.6} /> : <Play size={20} color="#A8335A" fill="#A8335A" />}
                  <Text maxFontSizeMultiplier={1.6} style={{ fontFamily: fonts.bold, fontSize: 16, color: '#A8335A' }}>{t(phase === 'ended' ? 'video.play.again' : 'video.play.play')}</Text>
                </View>
              )}
            </PressableScale>
          ) : null}
          {phase === 'loading' || blocked ? <ActivityIndicator size="large" color={started ? DARK.text : '#3A2A2F'} accessibilityLabel={t('video.play.loading')} style={{ position: 'absolute', top: '30%', alignSelf: 'center' }} /> : null}
          <View pointerEvents="none" accessible accessibilityLabel={t('video.play.seconds', { count: spokenSeconds(v.duration_ms) })} style={{ position: 'absolute', left: 14, bottom: 14, borderRadius: radii.pill, backgroundColor: 'rgba(29,20,23,0.8)', paddingHorizontal: 12, paddingVertical: 5 }}>
            <Text maxFontSizeMultiplier={1.4} style={{ fontFamily: fonts.bold, fontSize: 14, color: DARK.text, fontVariant: ['tabular-nums'] }}>{phase === 'playing' || phase === 'paused' ? `${clock(at)} / ${clock(v.duration_ms)}` : clock(v.duration_ms)}</Text>
          </View>
          {phase === 'playing' || phase === 'paused' ? <View style={{ position: 'absolute', right: 10, bottom: 8 }}>{round(muted ? VolumeX : Volume2, t(muted ? 'video.play.soundOn' : 'video.play.soundOff'), sound)}</View> : null}
        </View>
      }>
        {!started || blocked ? <>
          <Text accessibilityRole="header" maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.display, fontSize: 28, lineHeight: 38, color: DARK.text, textAlign: 'center' }}>{from}</Text>
          {v.note ? <Text maxFontSizeMultiplier={1.6} style={{ fontFamily: fonts.hand, fontSize: 24, lineHeight: 30, color: '#FFE3A0', textAlign: 'center' }}>{v.note}</Text> : null}
          {covered ? <>
            <DarkButton title={t('sensitive.notNow')} primary onPress={() => goBack()} />
            {media.canShow ? <>
              <DarkButton title={t('sensitive.show')} onPress={media.show} />
              <PressableScale onPress={() => router.push('/safety' as never)} accessibilityRole="link" accessibilityLabel={t('sensitive.report')} style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
                {text(t('sensitive.report'), { bold: true })}
              </PressableScale>
            </> : <DarkButton title={t('sensitive.help')} onPress={() => void Linking.openURL(HELP_URL).catch(() => {})} />}
          </> : blocked ? null : phase === 'error' ? <>
            <View accessibilityRole="alert" accessible>{text(t('video.play.cantLoad'), { bold: true, size: 16 })}</View>
            <DarkButton title={t('video.record.tryAgain')} onPress={() => void play(muted)} />
            {text(t('video.play.connection'))}
          </> : <>
            <DarkButton title={t('video.play.play')} primary onPress={() => void play(false)} />
            <DarkButton title={t('video.play.silent')} onPress={() => void play(true)} />
            {stay ? text(stay) : null}
          </>}
        </> : <>
          {phase === 'error' ? <><View accessibilityRole="alert" accessible>{text(t('video.play.cantLoad'), { bold: true, size: 16 })}</View><DarkButton title={t('video.record.tryAgain')} onPress={() => void play(muted)} /></> : null}
          {mine ? null : (
            <View style={{ flexDirection: big ? 'column' : 'row', gap: 10 }}>
              {tile(Heart, t('video.play.heart'), toggleHeart, { on: hearted, a11y: t(hearted ? 'video.play.heartOn' : 'video.play.heart') })}
              {tile(Pencil, t('video.play.note'), () => { pause(); setNote(v.answer ?? ''); setErr(null); setSheet('note'); })}
              {tile(Video, t('video.play.back'), () => { pause(); router.push({ pathname: '/video/record', params: { reply: id } } as never); })}
            </View>
          )}
          {!mine && v.answer ? <View accessible>{text(t('video.play.youWrote'))}<Text maxFontSizeMultiplier={1.6} style={{ fontFamily: fonts.hand, fontSize: 22, lineHeight: 28, color: '#FFE3A0', textAlign: 'center' }}>{v.answer}</Text></View> : null}
          <View style={{ gap: 2, marginTop: spacing.xs }}>
            {stay ? text(stay, { bold: true, size: 16 }) : null}
            {v.kept ? null : text(t(canSave ? 'video.play.keepHint' : 'video.play.keepHintOnly'))}
            {canSave ? null : text(name ? t('video.play.noSaveName', { name }) : t('video.play.noSaveThey'))}
          </View>
          <View style={{ flexDirection: big ? 'column' : 'row', gap: 10, marginTop: spacing.xs }}>
            {v.kept ? null : pill(t(ks.busy === 'keep' ? 'video.play.keeping' : 'video.play.keep'), () => void ks.keep(v))}
            {canSave ? pill(t(ks.busy === 'save' ? 'video.play.saving' : 'video.play.save'), () => void ks.save(v)) : null}
          </View>
        </>}
        {mine && (v.hearted || v.answer) ? (
          <View accessible style={{ gap: 2 }}>
            {v.hearted ? text(name ? t('video.play.gotHeartName', { name }) : t('video.play.gotHeartThey'), { bold: true, size: 16 }) : null}
            {v.answer ? <Text maxFontSizeMultiplier={1.6} style={{ fontFamily: fonts.hand, fontSize: 22, lineHeight: 28, color: '#FFE3A0', textAlign: 'center' }}>{v.answer}</Text> : null}
          </View>
        ) : null}
        {ks.busy === 'save' && !started ? text(t('video.play.saving')) : null}
        {news ? <View accessibilityLiveRegion="polite" accessibilityRole={news.bad ? 'alert' : undefined}>{text(news.text, { bold: true, color: news.bad ? DARK.pink : '#BFE8D0' })}</View> : null}
        {news?.settings ? <DarkButton title={t('video.permission.settings')} onPress={() => void openAppSettings()} /> : null}
        {err && !sheet ? <View accessibilityRole="alert" accessible>{text(err, { bold: true, color: DARK.pink })}</View> : null}
      </VideoStage>, true)}

      <Sheet visible={sheet != null} onClose={() => { if (!busy) setSheet(null); }} onClosed={onClosed} keyboardAware={sheet === 'note'}
        title={sheet === 'note' ? t('video.play.note') : sheet === 'delete' ? t('video.deleteBoth.title') : sheet === 'remove' ? t('video.removeMe.title') : undefined}>
        {sheet === 'more' ? <>
          {v.kept || blocked ? null : menuRow(Heart, t('video.play.keep'), () => closeThen(() => void ks.keep(v)))}
          {blocked ? null : canSave ? menuRow(Download, t('video.play.save'), () => closeThen(() => void ks.save(v)))
            : <Body muted style={{ textAlign: 'center' }}>{name ? t('video.play.noSaveName', { name }) : t('video.play.noSaveThey')}</Body>}
          {mine ? menuRow(Trash2, t('video.list.remove'), () => closeThen(() => setSheet('delete'))) : <>
            {menuRow(Trash2, t('video.play.removeMe'), () => closeThen(() => setSheet('remove')))}
            {menuRow(Flag, t('safety.report.item_video'), () => closeThen(() => setReporting(true)))}
          </>}
          <Button title={t('video.close')} variant="ghost" onPress={() => setSheet(null)} />
        </> : null}
        {sheet === 'note' ? <>
          <TextInput value={note} onChangeText={setNote} maxLength={NOTE_MAX} placeholder={t('video.play.notePlaceholder')} placeholderTextColor={c.textMuted} accessibilityLabel={t('video.play.notePlaceholder')} editable={!busy} maxFontSizeMultiplier={1.6}
            style={{ minHeight: 52, borderRadius: radii.input, borderWidth: 1.5, borderColor: c.border, backgroundColor: c.surface, color: c.text, paddingHorizontal: 16, paddingVertical: 8, fontFamily: note ? fonts.hand : fonts.medium, fontSize: note ? 21 : 16 }} />
          {err ? <Text accessibilityRole="alert" style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.danger, textAlign: 'center' }}>{err}</Text> : null}
          <Button title={name ? t('video.review.sendName', { name }) : t('video.review.sendThey')} disabled={busy || !note.trim()} onPress={() => void act(() => answerVideo(id, note), () => { haptics.vibeSent(); setSheet(null); })} />
          <Button title={t('video.notNow')} variant="ghost" onPress={() => setSheet(null)} />
        </> : null}
        {sheet === 'delete' || sheet === 'remove' ? <>
          <Body style={{ textAlign: 'center' }}>{sheet === 'delete' ? t(v.kept ? 'video.deleteBoth.bodyKept' : 'video.deleteBoth.body') : name ? t('video.removeMe.bodyName', { name }) : t('video.removeMe.bodyThey')}</Body>
          {err ? <Text accessibilityRole="alert" style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.danger, textAlign: 'center' }}>{err}</Text> : null}
          <Button title={t(sheet === 'delete' ? 'video.list.remove' : 'video.removeMe.yes')} disabled={busy} onPress={() => end(() => (sheet === 'delete' ? deleteForBoth(id) : removeForMe(id)))} />
          <Button title={t('video.later.keep')} variant="ghost" onPress={() => setSheet(null)} />
        </> : null}
      </Sheet>
      <KeepLimitSheet video={ks.limit} canSave={canSave} onClose={() => ks.setLimit(null)} onSave={(x) => void ks.save(x)} />
      <ReportSheet visible={reporting} kind="video" itemId={id} name={name} onClose={() => setReporting(false)} onReported={() => { refresh(); goBack(); }} />
    </>
  );
}
