// Memory detail body, shared by app/memories/[id].tsx and the right pane on wide windows (R15-14). Memory detail: big photo, caption, who added it and when. The author can edit the caption and date, or delete it.
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Image, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { KeyboardAvoid, scrollToEndWhenKeyboardUp } from './KeyboardAvoid';
import { useFocusEffect } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronUp } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth, useMyCouple } from '../lib/AppProvider';
import {
  canManageMemory, CAPTION_MAX, dateLabel, deleteMemory, editMemory, fetchMemory, invalidateMemories, isFutureDate, isoToParts, memoryError, memoryPhotoUrl, partsToISO,
} from '../lib/memoriesApi';
import { stepDateField, type DateParts } from '../lib/visitLogic';
import { BackRow } from './PlaceholderScreen';
import { SheetModal } from './SheetModal';
import { Body, Button, H1, PressableScale } from '../ui';
import { useTheme } from '../theme/useTheme';
import { fonts, radii, spacing } from '../theme/tokens';
import { OFFLINE_TEXT, offlineNoData } from '../lib/queryState';
import { goBack } from '../lib/goBack';
import { useT } from '../i18n';
import { LinkButton } from './dates/live/Bits';
import { ReportSheet } from './safety/ReportSheet';
import { MemoryPlaceCard } from './map/Entries';
import { useCheckedMedia } from '../lib/useSensitive';
import { SensitiveCover } from './SensitiveCover';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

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

export function MemoryDetailView({ id, embedded, onDeleted }: { id: string; embedded?: boolean; onDeleted?: () => void }) {
  const { c } = useTheme();
  const qc = useQueryClient();
  const insets = useSafeAreaInsets();
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const coupleId = pair?.couple.id;
  const myId = session?.user.id;

  const mem = useQuery({ queryKey: ['memory', id], queryFn: () => fetchMemory(id!), enabled: !!id });
  const m = mem.data ?? null;
  const url = useQuery({ queryKey: ['memory-photo', m?.storage_path], queryFn: () => memoryPhotoUrl(m!.storage_path!), enabled: !!m?.storage_path, staleTime: 10 * 60_000 });

  const [editing, setEditing] = useState(false);
  const [caption, setCaption] = useState('');
  const [date, setDate] = useState<DateParts>(isoToParts(null));
  const [confirm, setConfirm] = useState(false);
  const [report, setReport] = useState(false);
  const t = useT();
  const deleted = useRef(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [loadedPhotoUrl, setLoadedPhotoUrl] = useState<string | null>(null);
  const [failedPhotoUrl, setFailedPhotoUrl] = useState<string | null>(null);

  const scroller = useRef<any>(null);
  useFocusEffect(useCallback(() => {
    if (!editing) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { if (busy) return true; setEditing(false); return true; });
    return () => sub.remove();
  }, [editing, busy]));

  const mine = canManageMemory(m, myId);
  const adder = m ? (mine ? 'you' : pair?.partner?.display_name ?? 'your person') : '';
  const when = dateLabel(m?.milestone_date ?? m?.created_at).replace(/^Today, /, '');
  const photoUrl = url.data;
  const media = useCheckedMedia(m?.storage_path, photoUrl);
  const shownUri = media.uri;
  const photoLoaded = shownUri != null && loadedPhotoUrl === shownUri;
  const photoFailed = shownUri != null && failedPhotoUrl === shownUri;

  const startEdit = () => { if (!m) return; setCaption(m.caption ?? ''); setDate(isoToParts(m.milestone_date ?? m.created_at.slice(0, 10))); setErr(null); setEditing(true); };
  const stepDate = (f: 'm' | 'd' | 'y', d: 1 | -1) => setDate((p) => { const n = { ...p, ...stepDateField(p, f, d) }; return isFutureDate(n) ? p : n; });

  const saveEdit = async () => {
    if (!m || busy) return;
    setBusy(true); setErr(null);
    try {
      await editMemory(m.id, caption, date);
      await invalidateMemories(qc, coupleId, m.id);
      setEditing(false);
    } catch (e) { setErr(memoryError(e)); } finally { setBusy(false); }
  };
  const doDelete = async () => {
    if (!m || busy) return;
    setBusy(true); setErr(null);
    try {
      await deleteMemory(m.id);
      // The page changes once the sheet has slid away, or it would freeze halfway. Stays busy until then.
      deleted.current = true;
      setConfirm(false);
    } catch (e) { setConfirm(false); setErr(memoryError(e)); setBusy(false); }
  };
  const afterDelete = () => {
    if (!deleted.current) return;
    deleted.current = false;
    setBusy(false);
    if (onDeleted) onDeleted(); else goBack();
    void invalidateMemories(qc, coupleId, id);
  };

  return (
    <>
      <KeyboardAvoid behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <ScrollView ref={scroller} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: spacing.xl }}>
          {embedded ? null : <BackRow />}
          <H1>Memory</H1>
          {mem.isLoading ? <View style={{ marginTop: spacing.xl, alignItems: 'center' }}><ActivityIndicator color={c.primary} /></View> : null}
          {!mem.isLoading && !m ? <Body muted style={{ marginTop: spacing.lg }}>{offlineNoData(mem) ? OFFLINE_TEXT : 'This memory is not here any more.'}</Body> : null}
          {m ? (
            <>
              {/* Words only (a date night kept without a photo): no photo box. */}
              {m.storage_path && media.state === 'covered' ? <View style={{ marginTop: spacing.md, minHeight: 300 }}><SensitiveCover size="photo" canShow={media.canShow} onShow={media.show} /></View>
              : m.storage_path ? <View style={{ marginTop: spacing.md, aspectRatio: 1, borderRadius: radii.card, overflow: 'hidden', backgroundColor: c.glow, alignItems: 'center', justifyContent: 'center' }}>
                {shownUri && !photoFailed ? (
                  <>
                    <Image
                      source={{ uri: shownUri }}
                      resizeMode="cover"
                      accessibilityLabel={m.caption ? `Photo: ${m.caption}` : 'Memory photo'}
                      style={{ width: '100%', height: '100%' }}
                      onLoad={() => setLoadedPhotoUrl(shownUri)}
                      onError={() => setFailedPhotoUrl(shownUri)}
                    />
                    {!photoLoaded ? (
                      <View style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' }}>
                        <ActivityIndicator color={c.primary} />
                      </View>
                    ) : null}
                  </>
                ) : url.isError || photoFailed ? (
                  <View style={{ alignItems: 'center', gap: spacing.sm, padding: spacing.md }}>
                    <Body muted>The photo is not loading right now.</Body>
                    <Button title="Try again" variant="ghost" onPress={() => { setFailedPhotoUrl(null); setLoadedPhotoUrl(null); void url.refetch(); }} />
                  </View>
                ) : <ActivityIndicator color={c.primary} />}
              </View> : null}
              {editing ? (
                <>
                  <Text style={{ marginTop: spacing.md, fontFamily: fonts.bold, fontSize: 11, letterSpacing: 1, color: c.textMuted }}>CAPTION</Text>
                  <TextInput value={caption} onChangeText={(t) => setCaption(t.slice(0, CAPTION_MAX))} maxLength={CAPTION_MAX} multiline editable={!busy} onFocus={scrollToEndWhenKeyboardUp(scroller)}
                    placeholder="A few words about this moment" placeholderTextColor={c.textMuted} accessibilityLabel="Caption, optional"
                    style={{ marginTop: spacing.xs, minHeight: 96, borderRadius: radii.input, borderWidth: 1.5, borderColor: c.edgeRose, backgroundColor: c.surface, color: c.text, fontFamily: fonts.medium, fontSize: 16, padding: 14, textAlignVertical: 'top' }} />
                  <Text style={{ alignSelf: 'flex-end', fontFamily: fonts.medium, fontSize: 12, color: c.textMuted }}>{`${caption.length}/${CAPTION_MAX}`}</Text>
                  <Text style={{ marginTop: spacing.sm, fontFamily: fonts.bold, fontSize: 11, letterSpacing: 1, color: c.textMuted }}>{`DATE \u00B7 ${dateLabel(partsToISO(date))}`}</Text>
                  <View style={{ flexDirection: 'row', gap: spacing.sm, justifyContent: 'center', marginTop: spacing.sm }}>
                    <Step label="MONTH" value={MONTHS[date.m - 1]} onStep={(d) => stepDate('m', d)} />
                    <Step label="DAY" value={String(date.d)} onStep={(d) => stepDate('d', d)} />
                    <Step label="YEAR" value={String(date.y)} onStep={(d) => stepDate('y', d)} />
                  </View>
                </>
              ) : (
                <>
                  {m.caption ? <Text style={{ marginTop: spacing.md, fontFamily: fonts.bold, fontSize: 20, lineHeight: 26, color: c.text }}>{m.caption}</Text> : null}
                  <Text style={{ marginTop: spacing.xs, fontFamily: fonts.medium, fontSize: 14, color: c.textMuted }}>{`Added by ${adder}, ${when}`}</Text>
                  <MemoryPlaceCard memoryId={m.id} />
                  {!mine ? <Text style={{ marginTop: spacing.md, fontFamily: fonts.medium, fontSize: 13, color: c.textMuted }}>Only the person who added a memory sees Delete.</Text> : null}
                  {!mine ? <View style={{ alignItems: 'flex-start', marginLeft: -spacing.md }}><LinkButton title={t('safety.report.item_memory')} onPress={() => setReport(true)} /></View> : null}
                </>
              )}
              {err ? <Text accessibilityRole="alert" style={{ marginTop: spacing.sm, fontFamily: fonts.semibold, fontSize: 14, color: c.warning }}>{err}</Text> : null}
            </>
          ) : null}
        {m && mine ? (
          editing ? (
            <>
              <Button title={busy ? 'Saving…' : 'Save changes'} onPress={() => void saveEdit()} disabled={busy} />
              <Button title="Cancel" variant="ghost" onPress={() => setEditing(false)} disabled={busy} />
            </>
          ) : (
            <>
              <Button title="Edit" onPress={startEdit} disabled={busy} />
              <Button title="Delete" variant="ghost" onPress={() => setConfirm(true)} disabled={busy} />
            </>
          )
        ) : null}
        </ScrollView>
      </KeyboardAvoid>

      {m && !mine ? (
        <ReportSheet visible={report} kind="memory" itemId={m.id} name={pair?.partner?.display_name ?? null} onClose={() => setReport(false)}
          onReported={() => { if (onDeleted) onDeleted(); else goBack(); void invalidateMemories(qc, coupleId, id); }} />
      ) : null}
      <SheetModal visible={confirm} onClose={() => setConfirm(false)} onClosed={afterDelete} closeLabel="Keep it">
          <View accessibilityViewIsModal style={{ backgroundColor: c.surface, borderTopLeftRadius: radii.hero, borderTopRightRadius: radii.hero, padding: spacing.xl, paddingBottom: Math.max(insets.bottom, 24), gap: spacing.md, borderWidth: 1.5, borderColor: c.edgeRose }}>
            <Text accessibilityRole="header" maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.display, fontSize: 26, color: c.text, textAlign: 'center' }}>Delete this memory?</Text>
            <Text style={{ fontFamily: fonts.medium, fontSize: 15, lineHeight: 22, color: c.textMuted, textAlign: 'center' }}>It disappears for you both.</Text>
            <PressableScale onPress={() => void doDelete()} disabled={busy} haptic accessibilityLabel="Delete"
              style={{ minHeight: 52, borderRadius: radii.pill, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.6 : 1 }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.onPrimary }}>{busy ? 'Deleting…' : 'Delete'}</Text>
            </PressableScale>
            <PressableScale onPress={() => setConfirm(false)} disabled={busy} accessibilityLabel="Keep it"
              style={{ minHeight: 52, borderRadius: radii.pill, borderWidth: 2, borderColor: c.edgeRose, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.link }}>Keep it</Text>
            </PressableScale>
          </View>
      </SheetModal>
    </>
  );
}
