// "Your video": watch it, add a note, send it. The recording is already safe in the outbox, so closing the app loses nothing.
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { BackHandler, Keyboard, ScrollView, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { SwitchRow } from '../SwitchRow';
import { useRouter } from 'expo-router';
import { useEvent } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useQueryClient } from '@tanstack/react-query';
import { Pause, Play, X } from 'lucide-react-native';
import { useAuth, useMyCouple } from '../../lib/AppProvider';
import { useT } from '../../i18n';
import { partnerAsleep } from '../../lib/bedtime';
import { formatClockMinutes, useUses24h } from '../../lib/clockFormat';
import { errorCode, friendlyError } from '../../lib/errors';
import { goBack } from '../../lib/goBack';
import { parseClock } from '../../lib/time';
import { ENDED_WITHIN_S, useRepaintFrame } from '../../lib/useRepaintFrame';
import { useTopWhenLocked } from '../../lib/useTopWhenLocked';
import { useTick } from '../../lib/togetherHooks';
import { CONTENT_MAX } from '../../lib/windowClass';
import { clock, NOTE_MAX, SIDE_PAD } from '../../lib/videoLogic';
import { draftUri, rememberCanSave, takeBackVideo, useOutbox, useVideoState } from '../../lib/videoSend';
import type { VideoDraft } from '../../lib/videoOutbox';
import { qk } from '../../sync/realtime';
import { haptics } from '../../theme/haptics';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii, spacing } from '../../theme/tokens';
import { AuthTitle } from '../AuthBits';
import { Body, Button, Card, H1, IconButton, PressableScale, Screen } from '../../ui';
import { KeyboardAvoid, revealScrollY } from '../KeyboardAvoid';
import { Mochi } from '../Mochi';
import { Sheet } from '../visit/Sheet';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { pictureSize, useVideoLayout, VideoStage } from './VideoStage';
import { useMochiColours } from '../../lib/mochiColours';

type Phase = 'review' | 'sending' | 'sent' | 'waiting' | 'failed' | 'taken';

export function VideoReview({ draft, notice, chosen, onAgain }: { draft: VideoDraft; notice?: string | null; /** From the gallery, not filmed here. */ chosen?: boolean; onAgain: () => void }) {
  const { me: mochiMe, meWear } = useMochiColours();
  const { c } = useTheme();
  const t = useT();
  const router = useRouter();
  const qc = useQueryClient();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const layout = useVideoLayout();
  const column = layout.kind === 'column';
  const [headerH, setHeaderH] = useState(56);
  const [typing, setTyping] = useState(false);
  const field = useRef<ComponentRef<typeof TextInput>>(null);
  const outer = useRef<ComponentRef<typeof ScrollView>>(null);
  const inner = useRef<ComponentRef<typeof ScrollView>>(null);
  const offset = useRef(0);
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const { box, progress } = useOutbox();
  const state = useVideoState();
  const paused = state.data?.paused === true;
  const [refused, setRefused] = useState(false);
  const use24 = useUses24h();
  const now = new Date(useTick(30_000));
  const partner = pair?.partner;
  const name = partner?.display_name ?? null;
  const [phase, setPhase] = useState<Phase>('review');
  const [note, setNote] = useState(draft.note);
  const [canSave, setCanSave] = useState(draft.canSave);
  const [sheet, setSheet] = useState<'later' | 'limit' | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const player = useVideoPlayer(session ? draftUri(session.user.id, draft) : null);
  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing });
  useRepaintFrame(player, layout.kind);
  const asleep = !!partner && partnerAsleep({ now, tz: partner.timezone ?? 'UTC', start: partner.sleep_start, end: partner.sleep_end });

  const pause = useCallback(() => { try { player.pause(); } catch { /* released */ } }, [player]);
  const toggle = () => {
    if (isPlaying) { pause(); return; }
    if (player.duration > 0 && player.currentTime >= player.duration - ENDED_WITHIN_S) player.replay(); else player.play();
  };
  const askLater = useCallback(() => { pause(); setSheet('later'); }, [pause]);
  useEffect(() => {
    if (phase !== 'review') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { askLater(); return true; });
    return () => sub.remove();
  }, [phase, askLater]);

  useTopWhenLocked(!column, outer);
  // The whole note field stays above the keyboard (QA-P2-233). Measured after the avoiding padding has landed.
  const reveal = useCallback((keyboardTop: number) => {
    const scroller = (column ? outer : inner).current;
    if (!field.current?.isFocused() || !scroller) return;
    scroller.measureInWindow((_x: number, top: number, _w: number, h: number) => field.current?.measureInWindow((_fx: number, y: number, _fw: number, fh: number) => {
      const fieldTop = y - top + offset.current;
      const to = revealScrollY({ fieldTop, actionBottom: fieldTop + fh, visibleHeight: Math.min(h, keyboardTop - top) });
      if (to > offset.current) scroller.scrollTo({ y: to, animated: true });
    }));
  }, [column]);
  // Folding hands the scrolling to the other scroller, which starts at the top.
  useEffect(() => {
    offset.current = 0;
    const keyboard = Keyboard.metrics();
    if (!keyboard) return;
    const timer = setTimeout(() => reveal(keyboard.screenY), 150);
    return () => clearTimeout(timer);
  }, [reveal]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const up = Keyboard.addListener('keyboardDidShow', (e) => {
      setTyping(true);
      timer = setTimeout(() => reveal(e.endCoordinates.screenY), 150);
    });
    const down = Keyboard.addListener('keyboardDidHide', () => setTyping(false));
    return () => { clearTimeout(timer); up.remove(); down.remove(); };
  }, [reveal]);
  const onScroll = (e: { nativeEvent: { contentOffset: { y: number } } }) => { offset.current = e.nativeEvent.contentOffset.y; };

  const store = () => box?.update(draft.id, { note: note.trim(), canSave });
  const send = async () => {
    if (!box) return;
    pause(); store(); setErr(null);
    if (paused) { setPhase('review'); return; }
    if (!draft.replyTo && state.data && !state.data.can_send) { setSheet('limit'); return; }
    setPhase('sending');
    const r = await box.send(draft.id);
    if (r === 'sent') haptics.vibeSent();
    if (r === 'limit') { setPhase('review'); setSheet('limit'); return; }
    if (r === 'paused') {
      setPhase('review'); setRefused(true);
      if (pair) void qc.invalidateQueries({ queryKey: qk.videoState(pair.couple.id) });
      return;
    }
    if (r !== 'gone') setPhase(r);
  };
  // The page may only change once the sheet has slid away: leaving earlier blanks the whole app on Android (QA-P1-179).
  const afterSheet = useRef<(() => void) | null>(null);
  const closeThen = (next: () => void) => { afterSheet.current = next; setSheet(null); };
  const onSheetClosed = () => { const next = afterSheet.current; afterSheet.current = null; next?.(); };
  const keep = () => { store(); closeThen(goBack); };
  const remove = () => closeThen(() => { box?.remove(draft.id); goBack(); });
  const again = () => { pause(); box?.remove(draft.id); onAgain(); };
  const takeBack = async () => {
    setBusy(true); setErr(null);
    try {
      await takeBackVideo(draft.id);
      setPhase('taken');
      const cid = pair?.couple.id;
      if (cid) { void qc.invalidateQueries({ queryKey: qk.videos(cid) }); void qc.invalidateQueries({ queryKey: qk.videoState(cid) }); }
    } catch (e) { setErr(errorCode(e) === 'VIDEO_WATCHED' ? t('video.sent.tooLate') : friendlyError(e)); } finally { setBusy(false); }
  };

  if (phase !== 'review') {
    const pct = Math.round((progress[draft.id] ?? 0) * 100);
    const copy: Record<Exclude<Phase, 'review'>, [string, string]> = {
      sending: progress[draft.id] == null ? [t('video.sent.ready'), ''] : [t('video.sent.way'), t('video.sent.wayBody', { percent: pct })],
      sent: [t('video.sent.title'), asleep ? (name ? t('video.sent.asleepName', { name }) : t('video.sent.asleepThey')) : name ? t('video.sent.awakeName', { name }) : t('video.sent.awakeThey')],
      waiting: [t('video.sent.waitTitle'), t('video.sent.wait')],
      failed: [t('video.sent.failTitle'), t('video.sent.fail')],
      taken: [t('video.sent.takenTitle'), name ? t('video.sent.takenName', { name }) : t('video.sent.takenThey')],
    };
    return (
      <Screen>
        <ScrollView contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md }}>
          <Mochi mood={phase === 'waiting' ? 'sleeping' : 'happy'} color={mochiMe} wear={meWear} size={100} />
          <AuthTitle size={32}>{copy[phase][0]}</AuthTitle>
          <Body muted style={{ textAlign: 'center' }}>{copy[phase][1]}</Body>
          {err ? <Text accessibilityRole="alert" style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.danger, textAlign: 'center' }}>{err}</Text> : null}
        </ScrollView>
        <View style={{ gap: spacing.md, paddingBottom: spacing.md }}>
          {phase === 'failed' ? <Button title={t('video.list.retry')} onPress={() => void send()} /> : null}
          <Button title={t('video.done')} variant={phase === 'failed' ? 'ghost' : 'primary'} onPress={() => goBack()} />
          {phase === 'sent' ? <Button title={t('video.sent.takeBack')} variant="ghost" disabled={busy} onPress={() => void takeBack()} /> : null}
        </View>
      </Screen>
    );
  }

  const PlayIcon = isPlaying ? Pause : Play;
  return (
    <Screen wide style={column ? undefined : { padding: 0 }}>
      <View style={[{ flex: 1 }, column ? { width: '100%', maxWidth: CONTENT_MAX, alignSelf: 'center' } : null]}>
      <KeyboardAvoid behavior="padding" style={{ flex: 1 }}>
        <ScrollView ref={outer} onScroll={column ? onScroll : undefined} scrollEventThrottle={32} scrollEnabled={column} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}
          contentContainerStyle={[{ gap: spacing.md }, column ? { flexGrow: 1, paddingBottom: spacing.md } : { flex: 1, paddingTop: spacing.sm }, layout.kind === 'side' ? { paddingHorizontal: SIDE_PAD, paddingTop: SIDE_PAD, gap: SIDE_PAD } : null]}>
          <View onLayout={(e) => setHeaderH(e.nativeEvent.layout.height)} style={column ? { gap: spacing.md } : { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: layout.kind === 'table' ? spacing.lg : 0 }}>
            <View style={{ flexDirection: 'row' }}><IconButton icon={X} label={t('video.close')} onPress={askLater} /></View>
            <H1 style={column ? undefined : { marginBottom: 0 }}>{t('video.review.title')}</H1>
            {notice ? <Text accessibilityLiveRegion="polite" style={{ flexShrink: 1, fontFamily: fonts.bold, fontSize: 14, color: c.text }}>{notice}</Text> : null}
          </View>
          <VideoStage layout={layout} scrollRef={inner} onScroll={column ? undefined : onScroll}
            tableHeight={layout.kind === 'table' ? Math.max(80, typing ? 80 : layout.top - insets.top - spacing.sm - headerH - spacing.md) : 0} picture={
          <View style={{ ...pictureSize(layout, Math.max(220, Math.min(height * 0.36, 420))), borderRadius: radii.hero, overflow: 'hidden', backgroundColor: '#1D1417', borderWidth: 1.5, borderColor: c.border }}>
            <VideoView allowsVideoFrameAnalysis={false} player={player} style={{ flex: 1 }} contentFit="contain" nativeControls={false} allowsPictureInPicture={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
            <PressableScale onPress={toggle} accessibilityLabel={isPlaying ? t('video.review.pause') : t('video.review.play')} containerStyle={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: 'rgba(255,255,255,0.92)', alignItems: 'center', justifyContent: 'center', opacity: isPlaying ? 0 : 1 }}><PlayIcon size={28} color="#C2456A" fill="#C2456A" /></View>
            </PressableScale>
            <View pointerEvents="none" style={{ position: 'absolute', left: 14, bottom: 14, borderRadius: radii.pill, backgroundColor: 'rgba(29,20,23,0.8)', paddingHorizontal: 12, paddingVertical: 5 }}>
              <Text maxFontSizeMultiplier={1.4} style={{ fontFamily: fonts.bold, fontSize: 14, color: '#FFFFFF' }}>{clock(draft.ms)}</Text>
            </View>
          </View>
          }>
          <TextInput ref={field} onFocus={() => setTyping(true)} onBlur={() => setTyping(false)} value={note} onChangeText={setNote} maxLength={NOTE_MAX} placeholder={t('video.review.note')} placeholderTextColor={c.textMuted} accessibilityLabel={t('video.review.note')} returnKeyType="done"
            style={{ minHeight: 52, borderRadius: radii.pill, borderWidth: 1.5, borderColor: c.border, backgroundColor: c.surface, color: c.text, paddingHorizontal: 20, paddingVertical: 8, fontFamily: note ? fonts.hand : fonts.medium, fontSize: note ? 22 : 16 }} />
          <SwitchRow label={name ? t('video.review.saveName', { name }) : t('video.review.saveThey')} hint={t('video.review.saveHint')} value={canSave} onChange={(v) => { setCanSave(v); rememberCanSave(v); }}
            frame={(content) => <Card style={{ marginBottom: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>{content}</Card>}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{name ? t('video.review.saveName', { name }) : t('video.review.saveThey')}</Text>
            <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: c.textMuted }}>{t('video.review.saveHint')}</Text>
          </SwitchRow>
          <View style={{ gap: 4 }}>
            {asleep && partner?.sleep_end ? <Text style={{ fontFamily: fonts.bold, fontSize: 15, lineHeight: 21, color: c.text, textAlign: 'center' }}>{name ? t('video.review.asleepName', { name, time: formatClockMinutes(parseClock(partner.sleep_end), use24) }) : t('video.review.asleepThey', { time: formatClockMinutes(parseClock(partner.sleep_end), use24) })}</Text> : null}
            <Text style={{ fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, color: c.textMuted, textAlign: 'center' }}>{name ? t('video.review.staysName', { name }) : t('video.review.staysThey')}</Text>
          </View>
          <View style={{ flex: column ? 1 : 0 }} />
          {paused || refused ? <Text accessibilityRole="alert" style={{ fontFamily: fonts.bold, fontSize: 15, lineHeight: 21, color: c.text, textAlign: 'center' }}>{t('video.paused')}</Text> : null}
          <Button title={name ? t('video.review.sendName', { name }) : t('video.review.sendThey')} disabled={paused} onPress={() => void send()} />
          <Button title={t(chosen ? 'video.pick.another' : 'video.review.again')} variant="ghost" onPress={again} />
          </VideoStage>
        </ScrollView>
      </KeyboardAvoid>
      </View>
      <Sheet visible={sheet === 'later'} title={t('video.later.title')} onClose={() => setSheet(null)} onClosed={onSheetClosed}>
        <Body style={{ textAlign: 'center' }}>{t('video.later.body')}</Body>
        <Button title={t('video.later.keep')} onPress={keep} />
        <Button title={t('video.later.remove')} variant="ghost" onPress={remove} />
      </Sheet>
      <Sheet visible={sheet === 'limit'} title={t('video.limit.title')} onClose={() => setSheet(null)} onClosed={onSheetClosed}>
        <Body style={{ textAlign: 'center' }}>{name ? t('video.limit.bodyName', { name }) : t('video.limit.bodyThey')}</Body>
        <Button title={t('video.limit.keep')} onPress={keep} />
        <Button title={t('video.limit.pro')} variant="ghost" onPress={() => { store(); closeThen(() => router.push('/paywall' as never)); }} />
      </Sheet>
    </Screen>
  );
}
