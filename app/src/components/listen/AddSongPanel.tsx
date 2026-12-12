import { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Text, TextInput, View } from 'react-native';
import { Link2, X } from 'lucide-react-native';
import { useQueryClient } from '@tanstack/react-query';
import { Body, Button, Card, H1, PressableScale } from '../../ui';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii, spacing } from '../../theme/tokens';
import { useT } from '../../i18n';
import { friendlyError } from '../../lib/errors';
import { haptics } from '../../theme/haptics';
import { fetchSoundtrackYouTube, passPick, queueAdd } from '../../lib/listenApi';
import { updateListenNextPick, useListenQueue } from '../../lib/listenHooks';
import { newId } from '../../lib/data';
import { useAuth, useMyCouple } from '../../lib/AppProvider';
import { metaFromOembed } from '../../lib/songs';
import { nextPicker, youtubeVideoId } from '../../lib/listenSync';

const NOTE_MAX = 80;
const BLOCKED_STATUSES = new Set([401, 403, 404]);

export function AddSongPanel({ onClose, onAdded }: { onClose(): void; onAdded(): void }) {
  const { c } = useTheme();
  const t = useT();
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const queueState = useListenQueue();
  const myId = session?.user.id ?? '';
  const partnerName = pair?.partner?.display_name?.trim() || null;
  const [linkText, setLinkText] = useState('');
  const [title, setTitle] = useState('');
  const [thumbnail, setThumbnail] = useState<string | null>(null);
  const [selectedTrack, setSelectedTrack] = useState<{ videoId: string; title: string; thumbnail: string | null } | null>(null);
  const [note, setNote] = useState('');
  const [looking, setLooking] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [soundtrack, setSoundtrack] = useState<Awaited<ReturnType<typeof fetchSoundtrackYouTube>>>([]);
  const [soundtrackError, setSoundtrackError] = useState<string | null>(null);
  const clipboardRequest = useRef(0);
  const videoId = youtubeVideoId(linkText);
  const nextPick = queueState.data?.nextPick ?? null;
  const picker = nextPicker(nextPick, myId);

  useEffect(() => {
    let active = true;
    void fetchSoundtrackYouTube().then((rows) => {
      if (active) setSoundtrack(rows);
    }).catch((reason: unknown) => {
      if (active) setSoundtrackError(friendlyError(reason));
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    setBlocked(false);
    setError(null);
    if (!videoId) {
      setTitle('');
      setThumbnail(null);
      setLooking(false);
      return;
    }

    let active = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const prefill = selectedTrack?.videoId === videoId ? selectedTrack : null;
    setTitle(prefill?.title ?? '');
    setThumbnail(prefill?.thumbnail ?? null);
    setLooking(true);
    void fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`, { signal: controller.signal })
      .then(async (response) => {
        if (!active) return;
        if (BLOCKED_STATUSES.has(response.status)) {
          setBlocked(true);
          return;
        }
        if (!response.ok) {
          setTitle(prefill?.title ?? t('listen.add.genericYouTubeTitle'));
          return;
        }
        const payload = await response.json();
        if (!active) return;
        const meta = metaFromOembed(payload);
        setTitle(meta?.title ?? prefill?.title ?? t('listen.add.genericYouTubeTitle'));
        setThumbnail(meta?.artUrl ?? prefill?.thumbnail ?? null);
      })
      .catch(() => {
        if (active) setTitle(prefill?.title ?? t('listen.add.genericYouTubeTitle'));
      })
      .finally(() => {
        clearTimeout(timeout);
        if (active) setLooking(false);
      });
    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [videoId, selectedTrack, t]);

  const paste = async () => {
    const request = ++clipboardRequest.current;
    setError(null);
    try {
      const Clipboard = require('expo-clipboard') as typeof import('expo-clipboard');
      const pasted = await Clipboard.getStringAsync();
      if (request === clipboardRequest.current && pasted) {
        setSelectedTrack(null);
        setLinkText(pasted.slice(0, 1000));
      }
    } catch (reason) {
      if (request === clipboardRequest.current) setError(friendlyError(reason));
    }
  };

  const takePick = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const updatedNextPick = await passPick();
      if (pair?.couple.id) await updateListenNextPick(queryClient, pair.couple.id, updatedNextPick);
      await queryClient.invalidateQueries({ queryKey: ['listen-queue'] });
      haptics.vibeSent();
    } catch (reason) {
      haptics.gentleFailure();
      setError(friendlyError(reason));
    } finally {
      setBusy(false);
    }
  };

  const add = async () => {
    const finalTitle = title.trim().slice(0, 200);
    if (!videoId || !finalTitle || blocked || looking || busy) return;
    setBusy(true);
    setError(null);
    try {
      await queueAdd({
        clientId: newId(),
        videoId,
        title: finalTitle,
        thumb: thumbnail,
        note: note.trim().slice(0, NOTE_MAX) || null,
      });
      await queryClient.invalidateQueries({ queryKey: ['listen-queue'] });
      haptics.vibeSent();
    } catch (reason) {
      haptics.gentleFailure();
      setError(friendlyError(reason));
      return;
    } finally {
      setBusy(false);
    }
    onAdded();
  };

  const field = {
    minHeight: 52,
    borderRadius: radii.input,
    borderWidth: 1.5,
    borderColor: c.border,
    backgroundColor: c.surface,
    color: c.text,
    fontFamily: fonts.medium,
    fontSize: 16,
    paddingHorizontal: spacing.md,
  } as const;
  const turnCopy = useMemo(() => {
    const currentPicker = nextPicker(nextPick, myId);
    return currentPicker === 'me'
      ? t('listen.add.yourPick')
      : currentPicker === 'partner'
        ? partnerName
          ? t('listen.add.partnerPickNamed', { name: partnerName })
          : t('listen.add.partnerPickUnnamed')
        : t('listen.add.anyonesPick');
  }, [nextPick, myId, partnerName, t]);

  return (
    <Card quiet style={{ gap: spacing.md, marginBottom: spacing.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <H1 style={{ flex: 1, marginBottom: 0 }}>{t('listen.add.title')}</H1>
        <PressableScale
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t('listen.closeAddSong')}
          style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, backgroundColor: c.surface }}
        >
          <X size={20} color={c.text} />
        </PressableScale>
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 54, borderRadius: radii.pill, borderWidth: 1.5, borderColor: linkText.trim() ? c.primary : c.border, backgroundColor: c.surface, paddingHorizontal: spacing.md }}>
        <Link2 size={22} color={c.textMuted} />
        <TextInput
          value={linkText}
          onChangeText={(value) => { clipboardRequest.current += 1; setSelectedTrack(null); setError(null); setLinkText(value.slice(0, 1000)); }}
          placeholder={t('listen.add.pasteYouTubeLink')}
          placeholderTextColor={c.textMuted}
          accessibilityLabel={t('listen.add.pasteYouTubeLink')}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          style={{ flex: 1, minHeight: 52, color: c.text, fontFamily: fonts.medium, fontSize: 16, paddingHorizontal: spacing.xs }}
        />
        <PressableScale onPress={() => void paste()} accessibilityRole="button" accessibilityLabel={t('listen.add.paste')} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.xs }}>
          <Text style={{ color: c.link, fontFamily: fonts.bold, fontSize: 13 }}>{t('listen.add.paste')}</Text>
        </PressableScale>
      </View>
      {linkText.trim() && !videoId ? <Body style={{ color: c.warning }}>{t('listen.add.invalidYouTubeLink')}</Body> : null}
      {blocked ? <Body style={{ color: c.warning }}>{t('listen.add.embeddingBlocked')}</Body> : null}
      {videoId ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.sm, borderRadius: radii.card, borderWidth: 1.5, borderColor: c.border, backgroundColor: c.surface }}>
          {thumbnail ? <Image source={{ uri: thumbnail }} accessibilityLabel={t('listen.add.videoThumbnail')} style={{ width: 56, height: 56, borderRadius: radii.md }} /> : <View style={{ width: 56, height: 56, borderRadius: radii.md, backgroundColor: c.butter }} />}
          <View style={{ flex: 1, gap: 2 }}>
            <Text numberOfLines={1} style={{ color: c.text, fontFamily: fonts.bold, fontSize: 16 }}>{looking ? t('listen.add.lookingUp') : title || t('listen.add.genericYouTubeTitle')}</Text>
            <Text style={{ color: c.success, fontFamily: fonts.medium, fontSize: 13 }}>{turnCopy}</Text>
          </View>
        </View>
      ) : null}

      <View style={{ gap: spacing.xs }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{t('listen.add.whyThisOne')}</Text>
        <TextInput
          value={note}
          onChangeText={(value) => setNote(value.slice(0, NOTE_MAX))}
          placeholder={t('listen.add.whyThisOne')}
          placeholderTextColor={c.textMuted}
          accessibilityLabel={t('listen.add.whyThisOne')}
          maxLength={NOTE_MAX}
          multiline
          textAlignVertical="top"
          style={[field, { minHeight: 100, paddingTop: spacing.md }]}
        />
        <Body muted style={{ textAlign: 'right', marginTop: -spacing.md, paddingRight: spacing.sm }}>{t('listen.add.noteCount', { count: note.length, max: NOTE_MAX })}</Body>
      </View>

      {error ? <Text accessibilityRole="alert" style={{ fontFamily: fonts.medium, fontSize: 14, color: c.warning }}>{error}</Text> : null}
      <Button title={busy ? t('listen.add.adding') : t('listen.add.addToQueue')} onPress={() => void add()} disabled={!videoId || !title.trim() || looking || blocked || busy} />

      {soundtrack.length > 0 || soundtrackError ? (
        <View style={{ gap: spacing.sm }}>
          <H1 style={{ marginBottom: 0 }}>{t('listen.add.fromSoundtrack')}</H1>
          {soundtrackError ? <Body style={{ color: c.warning }}>{soundtrackError}</Body> : null}
          {soundtrack.map((song) => (
            <PressableScale
              key={song.id}
              accessibilityRole="button"
              accessibilityLabel={t('listen.add.chooseSoundtrackSong', { title: song.title })}
              onPress={() => {
                clipboardRequest.current += 1;
                const selectedVideoId = youtubeVideoId(song.url);
                setSelectedTrack(selectedVideoId ? { videoId: selectedVideoId, title: song.title, thumbnail: song.art_url } : null);
                setLinkText(song.url);
                setTitle(song.title);
                setThumbnail(song.art_url);
              }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, borderRadius: radii.card, backgroundColor: c.surface, padding: spacing.sm }}
            >
              {song.art_url ? <Image source={{ uri: song.art_url }} accessibilityIgnoresInvertColors style={{ width: 48, height: 48, borderRadius: radii.md }} /> : <View style={{ width: 48, height: 48, borderRadius: radii.md, backgroundColor: c.glow }} />}
              <Text numberOfLines={2} style={{ flex: 1, fontFamily: fonts.medium, fontSize: 15, color: c.text }}>{song.title}</Text>
            </PressableScale>
          ))}
        </View>
      ) : null}
      <View style={{ gap: spacing.xs }}>
        <Body>{turnCopy}</Body>
        {picker === 'partner' ? <Button title={t('listen.add.takePick')} variant="ghost" onPress={() => void takePick()} disabled={busy} /> : null}
      </View>
    </Card>
  );
}
