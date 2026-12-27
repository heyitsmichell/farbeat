// Today cards for things the partner left: the released morning voice, and the latest doodle. Nothing autoplays.
import { SensitiveCover } from './SensitiveCover';
import { useCheckedMedia } from '../lib/useSensitive';
import { LinkButton } from './dates/live/Bits';
import { useEffect, useMemo, useState } from 'react';
import { Image, Text, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth, useMyCouple } from '../lib/AppProvider';
import { qk } from '../sync/realtime';
import { useLatestDoodle, useVoiceActions, useVoices } from '../lib/togetherHooks';
import { voiceUrl, doodleUrl, latestDoodleFromMe, drewBackAfter } from '../lib/togetherApi';
import { formatDuration, parseDoodleStrokes } from '../lib/stepD';
import { DoodleView } from './DoodleView';
import { ReportSheet } from './safety/ReportSheet';
import { useT } from '../i18n';
import { Card, IconButton, PressableScale } from '../ui';
import { Ellipsis } from 'lucide-react-native';
import { useTheme } from '../theme/useTheme';
import { fonts, radii, spacing } from '../theme/tokens';

const DAY = 24 * 3_600_000;

export function VoiceCard({ partnerName }: { partnerName: string }) {
  const { c } = useTheme();
  const { session } = useAuth();
  const voices = useVoices();
  const act = useVoiceActions();
  const t = useT();
  const qc = useQueryClient();
  const coupleId = useMyCouple().data?.couple.id;
  const [report, setReport] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [err, setErr] = useState(false);
  const [player, setPlayer] = useState<AudioPlayer | null>(null);
  const v = useMemo(() => (voices.data ?? []).find((x) => x.recipient_id === session?.user.id && !x.superseded_at && !!x.released_at && Date.now() - new Date(x.released_at).getTime() < DAY && (!x.played_at || Date.now() - new Date(x.played_at).getTime() < 6 * 3_600_000)), [voices.data, session?.user.id]);
  useEffect(() => () => { player?.remove(); }, [player]);
  if (!v) return null;

  const toggle = async () => {
    setErr(false);
    try {
      if (player && playing) { player.pause(); setPlaying(false); return; }
      const url = await voiceUrl(v.storage_path);
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      player?.remove();
      const p = createAudioPlayer({ uri: url });
      p.addListener('playbackStatusUpdate', (s) => { if (s.didJustFinish) setPlaying(false); });
      setPlayer(p); setPlaying(true); p.play();
      if (!v.played_at) void act.markPlayed(v.id).catch(() => { /* retried next open */ });
    } catch { setErr(true); setPlaying(false); }
  };

  return (
    <Card style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
      <PressableScale onPress={() => void toggle()} haptic accessibilityLabel={playing ? 'Pause morning voice' : `Play good morning from ${partnerName}`} style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center' }}>
        {playing ? (
          <View style={{ flexDirection: 'row', gap: 5 }}><View style={{ width: 5, height: 18, borderRadius: 2, backgroundColor: c.onPrimary }} /><View style={{ width: 5, height: 18, borderRadius: 2, backgroundColor: c.onPrimary }} /></View>
        ) : (
          <View style={{ marginLeft: 4, width: 0, height: 0, borderTopWidth: 10, borderBottomWidth: 10, borderLeftWidth: 16, borderTopColor: 'transparent', borderBottomColor: 'transparent', borderLeftColor: c.onPrimary }} />
        )}
      </PressableScale>
      <View style={{ flex: 1 }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{`Good morning from ${partnerName} · ${formatDuration(v.duration_ms)}`}</Text>
        <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: c.textMuted }}>{err ? 'Could not load it. Try again in a moment.' : v.played_at ? 'Played · tap to hear again' : 'Tap to listen. It never plays on its own.'}</Text>
      </View>
      <IconButton icon={Ellipsis} label={t('safety.report.item_voice')} onPress={() => { if (playing) { player?.pause(); setPlaying(false); } setReport(true); }} />
      <ReportSheet visible={report} kind="voice" itemId={v.id} name={partnerName} onClose={() => setReport(false)}
        onReported={() => { if (coupleId) void qc.invalidateQueries({ queryKey: qk.voices(coupleId) }); }} />
    </Card>
  );
}

export function DoodleCard({ partnerName }: { partnerName: string }) {
  const { c } = useTheme();
  const router = useRouter();
  const t = useT();
  const qc = useQueryClient();
  const [report, setReport] = useState(false);
  const { session } = useAuth();
  const { data: d } = useLatestDoodle();
  const uid = session?.user.id;
  const { data: pair } = useMyCouple();
  const coupleId = pair?.couple.id as string | undefined;
  const sent = useQuery({ queryKey: coupleId && uid ? [...qk.doodle(coupleId), 'sent', uid] : ['doodle-sent-off'], queryFn: () => latestDoodleFromMe(uid!, coupleId!), enabled: !!coupleId && !!uid, staleTime: 30_000 });
  const mine = !!sent.data && drewBackAfter(sent.data.created_at, d?.created_at);
  const fresh = d && Date.now() - new Date(d.created_at).getTime() < 7 * DAY;
  const strokes = useMemo(() => (d?.kind === 'svg' ? parseDoodleStrokes(d.svg) : []), [d]);
  const photo = useQuery({ queryKey: ['doodle-photo', d?.photo_path], queryFn: () => doodleUrl(d!.photo_path!), enabled: d?.kind === 'photo' && !!d.photo_path, staleTime: 4 * 60_000 });
  const media = useCheckedMedia(d?.kind === 'photo' ? d.photo_path : null, photo.data);
  const sentFresh = mine && !!sent.data && Date.now() - new Date(sent.data.created_at).getTime() < 7 * DAY;
  if (!sentFresh && (!d || !fresh)) return null;
  if (sentFresh) {
    return (
      <PressableScale onPress={() => router.push('/doodle' as Href)} accessibilityLabel="You drew one back. Draw another" accessibilityRole="link">
        <Card quiet style={{ minHeight: 44, justifyContent: 'center' }}>
          <Text style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.textMuted }}>You drew one back</Text>
        </Card>
      </PressableScale>
    );
  }
  if (!d) return null;
  const size = 132;
  const covered = d.kind === 'photo' && media.state === 'covered';
  if (covered) {
    // Not one big button: the cover has its own.
    return (
      <View>
        <Card style={{ gap: spacing.sm }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text, paddingRight: 40 }}>{`${partnerName} drew you something`}</Text>
          {d.caption ? <Text style={{ fontFamily: fonts.hand, fontSize: 20, color: c.text }}>{d.caption}</Text> : null}
          <SensitiveCover size="photo" canShow={media.canShow} onShow={media.show} />
          <LinkButton title="Draw one back" onPress={() => router.push('/doodle' as Href)} />
        </Card>
        <View style={{ position: 'absolute', top: spacing.sm, right: spacing.sm }}><IconButton icon={Ellipsis} label={t('safety.report.item_doodle')} onPress={() => setReport(true)} /></View>
        <ReportSheet visible={report} kind="doodle" itemId={d.id} name={partnerName} onClose={() => setReport(false)}
          onReported={() => { if (coupleId) void qc.invalidateQueries({ queryKey: qk.doodle(coupleId) }); }} />
      </View>
    );
  }
  return (
    <View>
    <PressableScale onPress={() => router.push('/doodle' as Href)} accessibilityLabel={`Doodle from ${partnerName}${d.caption ? `: ${d.caption}` : ''}. Draw one back`} accessibilityRole="link">
      <Card style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.md }}>
        <View style={{ width: size + 12, height: size + 12, padding: 6, borderRadius: radii.sticker, backgroundColor: '#FFFFFF', borderWidth: 3, borderColor: c.border, transform: [{ rotate: '-2deg' }] }}>
          {d.kind === 'photo' ? (media.uri ? <Image source={{ uri: media.uri }} style={{ width: size, height: size, borderRadius: 8 }} accessibilityIgnoresInvertColors /> : null) : <DoodleView strokes={strokes} size={size} />}
        </View>
        <View style={{ flex: 1, minWidth: 140 }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text, paddingRight: 40 }}>{`${partnerName} drew you something`}</Text>
          {d.caption ? <Text style={{ fontFamily: fonts.hand, fontSize: 20, color: c.text }}>{d.caption}</Text> : null}
          <Text style={{ fontFamily: fonts.semibold, fontSize: 13, color: c.link, marginTop: 4 }}>Draw one back</Text>
        </View>
      </Card>
    </PressableScale>
    {/* Beside the card, not inside it: a button within a button is out of reach for screen readers. */}
    <View style={{ position: 'absolute', top: spacing.sm, right: spacing.sm }}><IconButton icon={Ellipsis} label={t('safety.report.item_doodle')} onPress={() => setReport(true)} /></View>
    <ReportSheet visible={report} kind="doodle" itemId={d.id} name={partnerName} onClose={() => setReport(false)}
      onReported={() => { if (coupleId) void qc.invalidateQueries({ queryKey: qk.doodle(coupleId) }); }} />
    </View>
  );
}
