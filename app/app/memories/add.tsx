// Add a memory: photo, caption, date. Photos permission pre-ask and denied states live here (nothing else owns them).
import { useEffect, useRef, useState } from 'react';
import { Alert, Image, Linking, Platform, Pressable, ScrollView, Text, TextInput, View, type LayoutChangeEvent } from 'react-native';
import { KeyboardAvoid, scrollToEndWhenKeyboardUp } from '../../src/components/KeyboardAvoid';
import { useQueryClient, onlineManager } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import { ChevronDown, ChevronUp, Images } from 'lucide-react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth, useMyCouple } from '../../src/lib/AppProvider';
import { addMemory, CAPTION_MAX, dateLabel, invalidateMemories, isFutureDate, memoryError, partsToISO, PICK_QUALITY, type AddStage } from '../../src/lib/memoriesApi';
import { datePartsOf, stepDateField, type DateParts } from '../../src/lib/visitLogic';
import { useProGate } from '../../src/components/ProMomentSheet';
import { MemoryPlaceField, useFreePhotos } from '../../src/components/map/Entries';
import { setMemoryPlace, useRefreshMap } from '../../src/lib/mapApi';
import type { City } from '../../src/lib/cities';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { SheetModal } from '../../src/components/SheetModal';
import { Body, Button, H1, PressableScale, Screen } from '../../src/ui';
import { useT } from '../../src/i18n';
import { maybeAskForReview } from '../../src/lib/review';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii, spacing } from '../../src/theme/tokens';
import { goBack } from '../../src/lib/goBack';
import { uuidv7 } from '../../src/sync/uuidv7';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const STAGE: Record<AddStage, string> = { preparing: 'Getting your photo ready…', uploading: 'Uploading your photo…', saving: 'Saving your memory…' };

type Photo = { uri: string; mime: string | null };
type View_ = 'form' | 'preask' | 'denied';

function useOnline(): boolean {
  const [on, setOn] = useState(onlineManager.isOnline());
  useEffect(() => onlineManager.subscribe(setOn), []);
  return on;
}

function Step({ label, value, onStep }: { label: string; value: string; onStep: (d: 1 | -1) => void }) {
  const { c } = useTheme();
  const btn = (d: 1 | -1) => (
    <Pressable onPress={() => onStep(d)} accessibilityRole="button" accessibilityLabel={`${d === 1 ? 'Later' : 'Earlier'} ${label.toLowerCase()}`}
      style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c.glow, alignItems: 'center', justifyContent: 'center' }}>
      {d === 1 ? <ChevronUp size={22} color={c.link} /> : <ChevronDown size={22} color={c.link} />}
    </Pressable>
  );
  return (
    <View accessible accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ text: value }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => onStep(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
      style={{ alignItems: 'center', gap: spacing.xs, backgroundColor: c.surfaceAlt, borderRadius: radii.md, paddingVertical: spacing.sm, paddingHorizontal: spacing.md, minWidth: 76 }}>
      <Text style={{ fontFamily: fonts.bold, fontSize: 11, letterSpacing: 1, color: c.textMuted }}>{label}</Text>
      {btn(1)}
      <Text maxFontSizeMultiplier={1.4} style={{ fontFamily: fonts.bold, fontSize: 22, color: c.text }}>{value}</Text>
      {btn(-1)}
    </View>
  );
}

function SheetButton({ title, onPress, primary }: { title: string; onPress: () => void; primary?: boolean }) {
  const { c } = useTheme();
  return (
    <PressableScale onPress={onPress} haptic accessibilityLabel={title}
      style={{ minHeight: 52, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: primary ? c.primary : c.surface, borderWidth: primary ? 0 : 2, borderColor: c.edgeRose }}>
      <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: primary ? c.onPrimary : c.link }}>{title}</Text>
    </PressableScale>
  );
}

export default function AddMemory() {
  const t = useT();
  const { c } = useTheme();
  const qc = useQueryClient();
  const insets = useSafeAreaInsets();
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const pro = useProGate();
  const free = useFreePhotos();
  const refreshMap = useRefreshMap();
  const [city, setCity] = useState<City | null>(null);
  const online = useOnline();
  const partner = pair?.partner?.display_name ?? 'They';
  const coupleId = pair?.couple.id;
  const userId = session?.user.id;

  const [photo, setPhoto] = useState<Photo | null>(null);
  const [caption, setCaption] = useState('');
  const [date, setDate] = useState<DateParts>(datePartsOf(new Date()));
  const [pickDate, setPickDate] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [view, setView] = useState<View_>('form');
  const [stage, setStage] = useState<AddStage | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const busy = stage !== null;
  const saving = useRef(false); // a second tap can land before the button is drawn as busy
  // One id per picked photo: a retry after a lost reply must not make a second memory.
  const draft = useRef<{ uri: string; id: string } | null>(null);
  const scroller = useRef<any>(null);
  const reduce = useReducedMotion();
  const justPicked = useRef(false);
  const toEnd = () => { justPicked.current = false; scroller.current?.scrollToEnd({ animated: !reduce }); };
  // Opening the date steppers scrolls just enough to show them above the pinned buttons.
  const showSteps = useRef(false);
  const viewH = useRef(0);
  const toSteps = (e: LayoutChangeEvent) => {
    if (!showSteps.current) return;
    showSteps.current = false;
    const { y, height } = e.nativeEvent.layout;
    const top = Math.max(0, Math.min(y, y + height + spacing.md - viewH.current));
    requestAnimationFrame(() => scroller.current?.scrollTo({ y: top, animated: !reduce })); // after the content has grown
  };
  // iOS cannot present the picker while the sheet is still up, so the choice runs once it has gone.
  const picked = useRef<(() => Promise<void>) | null>(null);
  const pick = (next: () => Promise<void>) => { picked.current = next; setSheet(false); };
  const runPicked = () => { const next = picked.current; picked.current = null; void next?.(); };

  const take = (r: ImagePicker.ImagePickerResult) => {
    const a = !r.canceled ? r.assets[0] : null;
    if (!a) return;
    setPhoto({ uri: a.uri, mime: a.mimeType ?? null });
  };
  const opts: ImagePicker.ImagePickerOptions = {
    mediaTypes: ['images'],
    quality: PICK_QUALITY,
    allowsEditing: false,
    exif: false,
    preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
  };

  const openLibrary = async () => {
    try { take(await ImagePicker.launchImageLibraryAsync(opts)); } catch (e) { setErr(memoryError(e)); }
  };
  const chooseLibrary = async () => {
    setErr(null);
    try {
      const p = await ImagePicker.getMediaLibraryPermissionsAsync();
      if (p.granted) { await openLibrary(); return; }
      if (p.status === 'denied' && !p.canAskAgain) { setView('denied'); return; }
      setView('preask');
    } catch { await openLibrary(); }
  };
  const continuePreAsk = async () => {
    try {
      const p = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (p.granted) { setView('form'); await openLibrary(); } else setView('denied');
    } catch { setView('denied'); }
  };
  const takePhoto = async () => {
    setErr(null);
    try {
      const p = await ImagePicker.requestCameraPermissionsAsync();
      if (!p.granted) { setErr('Camera access is off. You can turn it on in Settings, or choose from your library.'); return; }
      take(await ImagePicker.launchCameraAsync(opts));
    } catch { setErr('The camera is not available here. Choose from your library instead.'); }
  };

  const save = async () => {
    if (!photo || !coupleId || !userId || busy || saving.current) return;
    saving.current = true;
    setErr(null);
    try {
      setStage('preparing');
      const allowed = await free.allow(pro.pro);
      if (allowed === false || (allowed === null && !pro.check('memories'))) return;
      if (isFutureDate(date)) { setErr('Pick a date that is not in the future.'); return; }
      if (draft.current?.uri !== photo.uri) draft.current = { uri: photo.uri, id: uuidv7() };
      const id = await addMemory({ coupleId, userId, uri: photo.uri, mime: photo.mime, caption, takenOn: date }, setStage, draft.current.id);
      await invalidateMemories(qc, coupleId);
      if (city) await setMemoryPlace(id, city).catch(() => Alert.alert(t('map.memory.failed')));
      void refreshMap('memories');
      goBack();
      void maybeAskForReview('memory-saved');
    } catch (e) {
      if (!pro.handleError(e)) setErr(memoryError(e));
    } finally { saving.current = false; setStage(null); }
  };

  if (view === 'preask' || view === 'denied') {
    const ask = view === 'preask';
    return (
      <Screen>
        <View style={{ flex: 1, alignItems: 'center', paddingTop: spacing.xxl, gap: spacing.md }}>
          <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: c.glow, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: c.text }}>
            <Images size={32} color={c.text} />
          </View>
          <H1 style={{ textAlign: 'center' }}>{ask ? 'Add photos to memories' : 'Photos are turned off'}</H1>
          <Body muted style={{ textAlign: 'center' }}>
            {ask ? `Pick photos to keep in your shared memories with ${partner}. You choose which ones.` : `Farbeat needs photo access to add pictures to your memories with ${partner}.`}
          </Body>
          <View style={{ alignSelf: 'stretch', backgroundColor: c.surfaceAlt, borderRadius: radii.md, padding: spacing.md, gap: spacing.xs, borderWidth: 1.5, borderColor: c.border }}>
            {ask ? (
              <>
                <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: c.text }}>Selected Photos works too</Text>
                <Text style={{ fontFamily: fonts.medium, fontSize: 13, lineHeight: 19, color: c.textMuted }}>If you choose Selected Photos, Farbeat only sees those. You can add more any time in Settings › Farbeat › Photos.</Text>
              </>
            ) : (
              <>
                <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: c.text }}>To turn it on</Text>
                <Text style={{ fontFamily: fonts.medium, fontSize: 13, lineHeight: 19, color: c.textMuted }}>{'1. Tap Open Settings\n2. Tap Photos\n3. Choose Selected Photos or All Photos\n4. Come back to Farbeat'}</Text>
              </>
            )}
          </View>
        </View>
        <Button title={ask ? 'Continue' : 'Open Settings'} onPress={() => { if (ask) void continuePreAsk(); else void Linking.openSettings(); }} />
        <Button title="Not now" variant="ghost" onPress={() => setView('form')} />
      </Screen>
    );
  }

  const canSave = !!photo && online && !busy && !!coupleId;
  return (
    <Screen>
      <KeyboardAvoid behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <ScrollView ref={scroller} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: spacing.md }} onContentSizeChange={() => { if (justPicked.current) toEnd(); }} onLayout={(e) => { viewH.current = e.nativeEvent.layout.height; }}>
          <BackRow />
          <H1>Add a memory</H1>
          <Pressable onPress={() => setSheet(true)} disabled={busy} accessibilityRole="button" accessibilityLabel={photo ? 'Change photo' : 'Add a photo'}
            style={{ marginTop: spacing.md, height: 200, borderRadius: radii.card, overflow: 'hidden', backgroundColor: c.glow, justifyContent: 'flex-end', alignItems: 'flex-end', padding: spacing.sm }}>
            {photo ? <Image source={{ uri: photo.uri }} resizeMode="cover" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} accessibilityLabel="Your chosen photo" /> : null}
            <View style={{ minHeight: 44, paddingHorizontal: spacing.md, borderRadius: radii.pill, backgroundColor: c.surface, borderWidth: 1.5, borderColor: c.edgeRose, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: c.link }}>{photo ? 'Change photo' : 'Add a photo'}</Text>
            </View>
          </Pressable>

          <Text style={{ marginTop: spacing.md, fontFamily: fonts.bold, fontSize: 11, letterSpacing: 1, color: c.textMuted }}>CAPTION</Text>
          <TextInput value={caption} onChangeText={(t) => setCaption(t.slice(0, CAPTION_MAX))} maxLength={CAPTION_MAX} multiline editable={!busy} onFocus={scrollToEndWhenKeyboardUp(scroller)}
            placeholder="A few words about this moment" placeholderTextColor={c.textMuted} accessibilityLabel="Caption, optional"
            style={{ marginTop: spacing.xs, minHeight: 96, borderRadius: radii.input, borderWidth: 1.5, borderColor: c.edgeRose, backgroundColor: c.surface, color: c.text, fontFamily: fonts.medium, fontSize: 16, padding: 14, textAlignVertical: 'top' }} />
          <Text style={{ alignSelf: 'flex-end', fontFamily: fonts.medium, fontSize: 12, color: c.textMuted }}>{`${caption.length}/${CAPTION_MAX}`}</Text>

          <Text style={{ marginTop: spacing.sm, fontFamily: fonts.bold, fontSize: 11, letterSpacing: 1, color: c.textMuted }}>DATE</Text>
          <Pressable onPress={() => { showSteps.current = !pickDate; setPickDate(!pickDate); }} disabled={busy} accessibilityRole="button" accessibilityLabel={`Date, ${dateLabel(partsToISO(date))}. Change`}
            style={{ marginTop: spacing.xs, minHeight: 52, borderRadius: radii.input, borderWidth: 1.5, borderColor: c.edgeRose, backgroundColor: c.surface, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.text }}>{dateLabel(partsToISO(date))}</Text>
            <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.link }}>{pickDate ? 'Done' : 'Change'}</Text>
          </Pressable>
          {pickDate ? (
            <View onLayout={toSteps} style={{ flexDirection: 'row', gap: spacing.sm, justifyContent: 'center', marginTop: spacing.sm }}>
              <Step label="MONTH" value={MONTHS[date.m - 1]} onStep={(d) => setDate((p) => { const n = { ...p, ...stepDateField(p, 'm', d) }; return isFutureDate(n) ? p : n; })} />
              <Step label="DAY" value={String(date.d)} onStep={(d) => setDate((p) => { const n = { ...p, ...stepDateField(p, 'd', d) }; return isFutureDate(n) ? p : n; })} />
              <Step label="YEAR" value={String(date.y)} onStep={(d) => setDate((p) => { const n = { ...p, ...stepDateField(p, 'y', d) }; return isFutureDate(n) ? p : n; })} />
            </View>
          ) : null}
          <MemoryPlaceField day={partsToISO(date)} today={partsToISO(datePartsOf(new Date()))} onChange={setCity} disabled={busy}
            onPicked={(newLine) => { if (newLine) justPicked.current = true; else toEnd(); }} />

          {!online ? <Text accessibilityRole="alert" style={{ marginTop: spacing.sm, fontFamily: fonts.semibold, fontSize: 14, color: c.warning }}>You’re offline. Photos can’t wait in line, so connect to save this memory.</Text> : null}
          {busy && stage ? <Text accessibilityRole="progressbar" accessibilityLiveRegion="polite" style={{ marginTop: spacing.sm, fontFamily: fonts.semibold, fontSize: 14, color: c.text }}>{STAGE[stage]}</Text> : null}
          {err ? <Text accessibilityRole="alert" style={{ marginTop: spacing.sm, fontFamily: fonts.semibold, fontSize: 14, color: c.warning }}>{err}</Text> : null}
        </ScrollView>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.md, marginBottom: spacing.md }}>
          <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c.primary }} />
          <Text style={{ fontFamily: fonts.medium, fontSize: 14, color: c.textMuted }}>{`${partner} will see this too.`}</Text>
        </View>
        <Button title={busy ? 'Saving…' : 'Save memory'} onPress={() => void save()} disabled={!canSave} />
        <Button title="Cancel" variant="ghost" onPress={() => goBack()} disabled={busy} />
      </KeyboardAvoid>
      {pro.sheet}
      {free.sheet}

      <SheetModal visible={sheet} onClose={() => setSheet(false)} onClosed={runPicked} closeLabel="Close">
          <View accessibilityViewIsModal style={{ backgroundColor: c.surface, borderTopLeftRadius: radii.hero, borderTopRightRadius: radii.hero, padding: spacing.xl, paddingBottom: Math.max(insets.bottom, 24), gap: spacing.sm, borderWidth: 1.5, borderColor: c.edgeRose }}>
            <SheetButton title="Take a photo" primary onPress={() => pick(takePhoto)} />
            <SheetButton title="Choose from library" onPress={() => pick(chooseLibrary)} />
            <SheetButton title="Cancel" onPress={() => setSheet(false)} />
          </View>
      </SheetModal>
    </Screen>
  );
}
