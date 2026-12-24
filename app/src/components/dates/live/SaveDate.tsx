// After a date: keep it in Memories with an optional photo and a few words. Free for everyone. The draft and its ids
// stay on the phone until it is saved or put aside, so an offline or failed try can be sent again safely.
import { useEffect, useRef, useState } from 'react';
import { Alert, Image, ScrollView, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import { onlineManager, useQueryClient } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import { Camera } from 'lucide-react-native';
import { KeyboardAvoid, scrollToEndWhenKeyboardUp } from '../../KeyboardAvoid';
import { Button, H1, IconButton, PressableScale } from '../../../ui';
import { CloseIcon } from '../../icons';
import { useT } from '../../../i18n';
import { saveDate } from '../../../lib/datesApi';
import { checkPhoto, draftKey, PHOTO_MAX_BYTES, readDraft, saveAsideKey, savedByOther, savedNote, saveTooLate, type LiveSession, type SaveDraft } from '../../../lib/dateLive';
import { buildMemoryPath, CAPTION_MAX, cleanCaption, invalidateMemories, memoryError, PICK_QUALITY } from '../../../lib/memoriesApi';
import { prefs } from '../../../lib/mmkv';
import { stripImageLocationMetadata } from '../../../lib/stripImageLocationMetadata';
import { supabase } from '../../../lib/supabase';
import { uuidv7 } from '../../../sync/uuidv7';
import { useTheme } from '../../../theme/useTheme';
import { fonts, paperCard, radii, spacing } from '../../../theme/tokens';
import { ErrorLine, LinkButton } from './Bits';

const OPTIONS: ImagePicker.ImagePickerOptions = {
  mediaTypes: ['images'], quality: PICK_QUALITY, allowsEditing: false, exif: false,
  preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
};

function useOnline(): boolean {
  const [on, setOn] = useState(onlineManager.isOnline());
  useEffect(() => onlineManager.subscribe(setOn), []);
  return on;
}

type PhotoProblem = 'datesLive.pickFailed' | 'datesLive.tooBig' | 'memoryAdd.unsupportedImageFormat';
type ReadPhoto = { bytes: Uint8Array; ext: 'jpg' | 'png' } | { problem: PhotoProblem };

/** The picked file sits in a cache folder, so it may be gone by the time a draft is sent. */
async function readPhoto(uri: string): Promise<ReadPhoto> {
  let bytes: Uint8Array;
  try { bytes = new Uint8Array(await (await fetch(uri)).arrayBuffer()); } catch { return { problem: 'datesLive.pickFailed' }; }
  const kind = checkPhoto(bytes);
  if (kind === 'unreadable') return { problem: 'datesLive.pickFailed' };
  if (kind === 'tooBig') return { problem: 'datesLive.tooBig' };
  if (kind === 'unsupported') return { problem: 'memoryAdd.unsupportedImageFormat' };
  return { bytes: stripImageLocationMetadata(bytes), ext: kind };
}

async function uploadPhoto(coupleId: string, userId: string, id: string, { bytes, ext }: { bytes: Uint8Array; ext: 'jpg' | 'png' }): Promise<string> {
  const path = buildMemoryPath(coupleId, userId, id, ext);
  // No upsert: a free couple may only add this one photo, not change it. Already there means an earlier try got it up.
  const up = await supabase.storage.from('memories').upload(path, bytes, { contentType: ext === 'jpg' ? 'image/jpeg' : 'image/png', upsert: false });
  if (up.error && !/already exists|duplicate/i.test(up.error.message)) throw up.error;
  return path;
}

export function SaveDate({ session, coupleId, myId, name, refetch, onClose, onMemories }: {
  session: LiveSession; coupleId: string; myId: string; name: string | null;
  refetch: () => Promise<LiveSession | undefined>; onClose: () => void; onMemories: () => void;
}) {
  const { c } = useTheme();
  const t = useT();
  const qc = useQueryClient();
  const online = useOnline();
  const key = draftKey(session.id);
  const [draft, setDraft] = useState<SaveDraft>(() => readDraft(prefs.getString(key), uuidv7));
  const draftRef = useRef(draft);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [theirs, setTheirs] = useState(false);
  const wasOpen = useRef(!session.saved);
  const scroller = useRef<ScrollViewInstance>(null);

  const put = (patch: Partial<SaveDraft>) => {
    draftRef.current = { ...draftRef.current, ...patch };
    setDraft(draftRef.current);
    prefs.set(key, JSON.stringify(draftRef.current));
  };

  const take = (r: ImagePicker.ImagePickerResult) => {
    const a = !r.canceled ? r.assets[0] : null;
    if (!a) return;
    const mime = (a.mimeType ?? '').toLowerCase();
    if (mime && !['image/jpeg', 'image/jpg', 'image/png'].includes(mime)) { setError(t('memoryAdd.unsupportedImageFormat')); return; }
    if (a.fileSize && a.fileSize > PHOTO_MAX_BYTES) { setError(t('datesLive.tooBig')); return; }
    setError(null);
    put({ photo: { id: uuidv7(), uri: a.uri, mime: a.mimeType ?? null } });
  };
  const library = async () => {
    try { take(await ImagePicker.launchImageLibraryAsync(OPTIONS)); } catch { setError(t('datesLive.pickFailed')); }
  };
  const camera = async () => {
    try {
      const p = await ImagePicker.requestCameraPermissionsAsync();
      if (!p.granted) { setError(t('datesLive.cameraOff')); return; }
      take(await ImagePicker.launchCameraAsync(OPTIONS));
    } catch { setError(t('datesLive.pickFailed')); }
  };
  const choose = () => Alert.alert(t('datesLive.addPhoto'), undefined, [
    { text: t('datesLive.takePhoto'), onPress: () => { void camera(); } },
    { text: t('datesLive.library'), onPress: () => { void library(); } },
    { text: t('datesLive.cancel'), style: 'cancel' },
  ], { cancelable: true });

  const dropPhoto = (problem: PhotoProblem) => {
    put({ photo: null });
    setError(t(problem));
  };

  const save = async () => {
    if (busyRef.current || !online) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      if ((await refetch())?.saved) return; // the note below says whose
      const picked = draftRef.current.photo;
      const read = picked ? await readPhoto(picked.uri) : null;
      if (read && 'problem' in read) { dropPhoto(read.problem); return; } // the words stay
      put({ tried: true });
      const d = draftRef.current;
      const path = picked && read ? await uploadPhoto(coupleId, myId, picked.id, read) : null;
      const result = await saveDate(session.id, d.memoryId, cleanCaption(d.caption), path);
      prefs.remove(key);
      if (savedByOther(result, d.memoryId)) {
        if (path) void supabase.storage.from('memories').remove([path]);
        setTheirs(true);
        return;
      }
      await invalidateMemories(qc, coupleId);
      onMemories();
    } catch (e) {
      // A refused upload or save can simply mean it is saved already.
      const now = await refetch().catch(() => undefined);
      if (!now?.saved) setError(memoryError(e));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  // Leaving (the X, Android back) keeps the draft. Only "Not now" puts it aside.
  const close = () => { if (!busyRef.current) onClose(); };
  const notNow = () => {
    if (busyRef.current) return;
    prefs.remove(key);
    prefs.set(saveAsideKey(session.id), true);
    onClose();
  };

  const note = theirs ? 'partner' : busy ? null : savedNote(session.saved, wasOpen.current, draft.tried);
  const late = saveTooLate(session, Date.now());
  const over = !!note || late;
  useEffect(() => { if (over) prefs.remove(key); }, [over, key]);
  const started = session.started_at ? new Date(session.started_at) : new Date();
  const when = started.toLocaleDateString('en', { weekday: 'short', month: 'short', day: 'numeric' });

  const header = (
    <>
      <View style={{ flexDirection: 'row' }}><IconButton icon={CloseIcon} label={t('datesLive.closeSave')} onPress={close} /></View>
      <H1 style={{ marginTop: spacing.md, marginBottom: 0 }}>{t('datesLive.saveTitle')}</H1>
      <Text maxFontSizeMultiplier={1.8} style={{ fontFamily: fonts.medium, fontSize: 15, color: c.textMuted }}>{`${session.title} · ${when}`}</Text>
    </>
  );

  if (note || late) {
    const line = late && !note ? t('datesLive.tooLate')
      : note === 'partner' ? (name ? t('datesLive.savedByName', { name }) : t('datesLive.savedByThey'))
        : t('datesLive.savedAlready');
    return (
      <View style={{ flex: 1 }}>
        <ScrollView style={{ flex: 1 }}>
          {header}
          <Text accessibilityLiveRegion="polite" maxFontSizeMultiplier={2} style={{ marginTop: spacing.xl, fontFamily: fonts.semibold, fontSize: 17, color: c.text, textAlign: 'center' }}>{line}</Text>
        </ScrollView>
        <Button title={t('datesLive.seeMemories')} onPress={() => { prefs.remove(key); onMemories(); }} />
        <LinkButton title={t('datesLive.toDates')} onPress={close} />
      </View>
    );
  }

  return (
    <KeyboardAvoid behavior="padding" style={{ flex: 1 }}>
      <ScrollView ref={scroller} style={{ flex: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: spacing.md }}>
        {header}
        {/* The square photo fills the paper, so the frame carries the size limit and stays centred. */}
        <View style={{ marginTop: spacing.lg, paddingHorizontal: spacing.lg }}>
          <View style={{ width: '100%', maxWidth: 300 + spacing.md * 2, alignSelf: 'center', backgroundColor: paperCard.paper, padding: spacing.md, borderRadius: radii.sm, transform: [{ rotate: '-1.5deg' }] }}>
            <PressableScale onPress={choose} disabled={busy} accessibilityLabel={t(draft.photo ? 'datesLive.changePhoto' : 'datesLive.addPhoto')}
              style={{ aspectRatio: 1, alignSelf: 'stretch', overflow: 'hidden', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, backgroundColor: c.skyTint, borderRadius: 4 }}>
              {draft.photo ? <Image source={{ uri: draft.photo.uri }} onError={() => dropPhoto('datesLive.pickFailed')} resizeMode="cover" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
                : (
                  <>
                    <Camera size={36} color={c.onSky} />
                    <Text maxFontSizeMultiplier={1.6} style={{ fontFamily: fonts.bold, fontSize: 16, color: c.onSky }}>{t('datesLive.addPhoto')}</Text>
                  </>
                )}
            </PressableScale>
            <TextInput value={draft.caption} onChangeText={(v) => put({ caption: v.slice(0, CAPTION_MAX) })} maxLength={CAPTION_MAX} multiline editable={!busy}
              onFocus={scrollToEndWhenKeyboardUp(scroller)} placeholder={t('datesLive.captionHint')} placeholderTextColor={paperCard.muted} accessibilityLabel={t('datesLive.captionA11y')}
              style={{ minHeight: 72, marginTop: spacing.sm, fontFamily: fonts.hand, fontSize: 22, color: paperCard.ink, textAlign: 'center', textAlignVertical: 'center' }} />
          </View>
        </View>
        {draft.photo ? <LinkButton title={t('datesLive.removePhoto')} disabled={busy} onPress={() => put({ photo: null })} /> : null}
        <Text maxFontSizeMultiplier={1.8} style={{ marginTop: spacing.lg, fontFamily: fonts.medium, fontSize: 13, color: c.textMuted, textAlign: 'center' }}>{t('datesLive.bothFind')}</Text>
      </ScrollView>
      <ErrorLine text={online ? error : t('datesLive.offline')} />
      <Button title={t(busy ? 'datesLive.saving' : 'datesLive.save')} onPress={() => { void save(); }} disabled={busy || !online} />
      <LinkButton title={t('datesLive.notNow')} onPress={notNow} disabled={busy} />
    </KeyboardAvoid>
  );
}
