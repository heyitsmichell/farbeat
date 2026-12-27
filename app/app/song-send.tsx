// Our soundtrack: paste a Spotify / Apple Music / YouTube link, see its public preview, add a few words, send.
import { useEffect, useState } from 'react';
import { Image, ScrollView, Text, TextInput, View } from 'react-native';
import { useMyCouple, useAuth } from '../src/lib/AppProvider';
import { useSongActions, useSongs } from '../src/lib/phase1';
import { fetchSongMeta, parseSongLink, PROVIDER_LABEL, sentSongToday, SONG_NOTE_MAX, type SongMeta } from '../src/lib/songs';
import { friendlyError } from '../src/lib/errors';
import { useProGate } from '../src/components/ProMomentSheet';
import { KeyboardAvoid } from '../src/components/KeyboardAvoid';
import { BackRow } from '../src/components/PlaceholderScreen';
import { MusicNoteIcon } from '../src/components/icons';
import { Body, Button, Card, H1, PressableScale, Screen } from '../src/ui';
import { haptics } from '../src/theme/haptics';
import { useTheme } from '../src/theme/useTheme';
import { fonts, radii, spacing } from '../src/theme/tokens';
import { goBack } from '../src/lib/goBack';

export default function SongSend() {
  const { c } = useTheme();
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const name = pair?.partner?.display_name ?? 'your person';
  const pro = useProGate();
  const { songs } = useSongs();
  const act = useSongActions();
  const [text, setText] = useState('');
  const [meta, setMeta] = useState<SongMeta | null>(null);
  const [looking, setLooking] = useState(false);
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const link = parseSongLink(text);
  const usedFree = sentSongToday(songs, session?.user.id);

  useEffect(() => {
    setMeta(null); setTitle('');
    if (!link) return;
    let live = true;
    setLooking(true);
    void fetchSongMeta(link).then((m) => { if (live) { setMeta(m); setLooking(false); } });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [link?.url]);

  const paste = async () => {
    // Lazy: dev clients built before expo-clipboard was added have no native module, and a top-level import would crash this screen.
    try {
      const Clipboard = require('expo-clipboard') as typeof import('expo-clipboard');
      const s = await Clipboard.getStringAsync();
      if (s) setText(s.slice(0, 600));
    } catch { /* clipboard unavailable: typing or the keyboard's paste still works */ }
  };

  const finalTitle = (meta?.title ?? title).trim();
  const canSend = !!link && !!finalTitle && !looking && !act.busy;

  const send = async () => {
    if (!link || !finalTitle) return;
    setErr(null);
    if (!pro.pro && usedFree) { pro.show('song'); return; }
    try {
      await act.send({ provider: link.provider, url: link.url, title: finalTitle.slice(0, 200), artist: meta?.artist ?? null, artUrl: meta?.artUrl ?? null, note: note.trim().slice(0, SONG_NOTE_MAX) || null });
      haptics.vibeSent();
      goBack();
    } catch (e) {
      if (pro.handleError(e)) return;
      haptics.gentleFailure(); setErr(friendlyError(e));
    }
  };

  const input = { minHeight: 52, borderRadius: radii.input, borderWidth: 1.5, borderColor: c.border, backgroundColor: c.surface, color: c.text, fontFamily: fonts.medium, fontSize: 16, paddingHorizontal: 14 } as const;

  return (
    <Screen>
      <BackRow />
      <KeyboardAvoid behavior="padding" style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} style={{ marginHorizontal: -spacing.lg }} contentContainerStyle={{ flexGrow: 1, paddingHorizontal: spacing.lg }}>
          <H1>{`Send ${name} a song`}</H1>
          <Body muted>Paste a link from Spotify, Apple Music or YouTube.</Body>

          <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md, alignItems: 'center' }}>
            <TextInput value={text} onChangeText={setText} placeholder="Paste a song link" placeholderTextColor={c.textMuted} autoCapitalize="none" autoCorrect={false} keyboardType="url"
              accessibilityLabel="Song link" numberOfLines={1} style={[input, { flex: 1 }]} />
            <PressableScale onPress={() => void paste()} accessibilityRole="button" accessibilityLabel="Paste" style={{ minHeight: 52, paddingHorizontal: 16, borderRadius: radii.pill, justifyContent: 'center', backgroundColor: c.surface, borderWidth: 2, borderColor: c.border }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.link }}>Paste</Text>
            </PressableScale>
          </View>
          {text.trim() && !link ? <Text accessibilityRole="alert" style={{ marginTop: spacing.xs, fontFamily: fonts.semibold, fontSize: 14, color: c.warning }}>That doesn’t look like a Spotify, Apple Music or YouTube link.</Text> : null}

          {link ? (
            <Card style={{ marginTop: spacing.md, flexDirection: 'row', gap: 14, alignItems: 'center' }}>
              {meta?.artUrl ? <Image source={{ uri: meta.artUrl }} style={{ width: 84, height: 84, borderRadius: 14 }} accessibilityIgnoresInvertColors />
                : <View style={{ width: 84, height: 84, borderRadius: 14, backgroundColor: c.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}><MusicNoteIcon size={34} color={c.textMuted} /></View>}
              <View style={{ flex: 1, gap: 2 }}>
                {looking ? <Text style={{ fontFamily: fonts.semibold, fontSize: 15, color: c.textMuted }}>Looking it up…</Text>
                  : meta ? (<>
                    <Text numberOfLines={2} style={{ fontFamily: fonts.bold, fontSize: 18, color: c.text }}>{meta.title}</Text>
                    {meta.artist ? <Text numberOfLines={1} style={{ fontFamily: fonts.semibold, fontSize: 15, color: c.textMuted }}>{meta.artist}</Text> : null}
                  </>) : (
                    <TextInput value={title} onChangeText={(t) => setTitle(t.slice(0, 200))} placeholder="Song name" placeholderTextColor={c.textMuted} accessibilityLabel="Song name"
                      style={[input, { minHeight: 44 }]} />
                  )}
                <View style={{ alignSelf: 'flex-start', marginTop: 6, backgroundColor: c.mintTint, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 }}>
                  <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: c.onMint }}>{PROVIDER_LABEL[link.provider]}</Text>
                </View>
              </View>
            </Card>
          ) : null}
          {link && !looking && !meta ? <Body muted style={{ marginTop: spacing.xs }}>We couldn’t read the song name. Type it in.</Body> : null}

          <Text style={{ marginTop: spacing.md, fontFamily: fonts.bold, fontSize: 16, color: c.text }}>Why this one? (optional)</Text>
          <TextInput value={note} onChangeText={(t) => setNote(t.slice(0, SONG_NOTE_MAX))} placeholder={`A few words for ${name}`} placeholderTextColor={c.textMuted} maxLength={SONG_NOTE_MAX} accessibilityLabel="A few words"
            style={[input, { marginTop: spacing.xs }]} />

          {!pro.pro ? (
            <View style={{ marginTop: spacing.md, backgroundColor: c.glow, borderRadius: radii.card, padding: 14 }}>
              <Text style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.text }}>
                {usedFree ? 'You sent today’s free song. Send as many as you like with Farbeat Pro.' : 'Your free song for today. Send as many as you like with Farbeat Pro.'}
              </Text>
            </View>
          ) : null}
          <Body muted style={{ marginTop: spacing.sm }}>{`${name} gets a little card and can open it in their own music app.`}</Body>
          {err ? <Text accessibilityRole="alert" style={{ marginTop: spacing.sm, fontFamily: fonts.semibold, fontSize: 14, color: c.warning }}>{err}</Text> : null}
          <View style={{ marginTop: spacing.md, marginBottom: spacing.xl }}>
            <Button title={act.busy ? 'Sending…' : `Send to ${name}`} onPress={() => void send()} disabled={!canSend} />
          </View>
        </ScrollView>
      </KeyboardAvoid>
      {pro.sheet}
    </Screen>
  );
}
