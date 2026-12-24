// Edit one time in a city: been or someday, its month, its note. Either person may.
import { useState } from 'react';
import { Alert } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { InlineError } from '../../src/components/InlineError';
import { TextButton } from '../../src/components/map/Bits';
import { PlaceForm, type PlaceDraft } from '../../src/components/map/PlaceFields';
import { useAddedBy } from '../../src/components/map/PlaceSheet';
import { useT } from '../../src/i18n';
import { friendlyError } from '../../src/lib/errors';
import { goBack } from '../../src/lib/goBack';
import { editPlace, removePlace, useRefreshMap, useWorld } from '../../src/lib/mapApi';
import type { PlaceRow } from '../../src/lib/mapLogic';
import { showMapToast } from '../../src/lib/mapStore';
import { useReleasedExit } from '../../src/lib/useReleasedExit';
import { usePeople } from '../../src/lib/visitHooks';
import { Body, LoadingSkeleton, Screen } from '../../src/ui';

export default function EditPlace() {
  const t = useT();
  const { id, kind } = useLocalSearchParams<{ id: string; kind?: string }>();
  const q = useWorld();
  // the row as it was when the page opened: a refresh must not change what is being typed
  const [row, setRow] = useState<PlaceRow | null>(null);
  const found = q.data?.places.find((p) => p.id === id);
  if (!row && found) setRow(found);
  if (row) {
    const others = q.data?.places.filter((p) => p.city_id === row.city_id && p.kind === row.kind && p.id !== row.id).length ?? 0;
    return <Form row={row} went={kind === 'been'} others={others} />;
  }
  return <Screen><BackRow />{q.isError && !q.data ? <InlineError message={t('map.status.failed')} busy={q.isFetching} onRetry={() => void q.refetch()} /> : q.isFetching ? <LoadingSkeleton rows={2} /> : <Body muted>{t('map.place.gone')}</Body>}</Screen>;
}

function Form({ row, went, others }: { row: PlaceRow; went: boolean; others: number }) {
  const t = useT();
  const { partner, myId } = usePeople();
  const refresh = useRefreshMap();
  const by = useAddedBy(myId, partner)(row);
  const [draft, setDraft] = useState<PlaceDraft>({ kind: went ? 'been' : row.kind, month: row.month, note: row.note ?? '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dirty = draft.kind !== row.kind || draft.month !== row.month || draft.note.trim() !== (row.note ?? '');
  const leave = useReleasedExit(dirty || busy, (discard) => {
    if (busy) return;
    Alert.alert(t('map.place.discard'), t('map.place.discardBody'), [{ text: t('map.place.keep'), style: 'cancel' }, { text: t('map.place.discardYes'), style: 'destructive', onPress: discard }]);
  });
  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setError(null);
    try { await work(); void refresh(); leave(goBack); } catch (e) { setError(friendlyError(e)); } finally { setBusy(false); }
  };
  const save = () => run(async () => { if (dirty) await editPlace({ id: row.id, kind: draft.kind, month: draft.month, note: draft.note.trim() || null }); });
  const removeOne = () => run(async () => {
    await removePlace(row.id, false);
    showMapToast({ text: t('map.toast.timeOff', { city: row.label }), undo: { placeId: row.id, city: row.label } });
  });
  return (
    <PlaceForm title={row.label} region={[row.region, by].filter(Boolean).join(' · ') || null} partner={partner} draft={draft} onChange={setDraft} fromVisit={!!row.visit_id} busy={busy} error={error}
      saveTitle={t('map.place.saveChanges')} onSave={() => void save()} below={others ? <TextButton title={t('map.sheet.removeOne')} onPress={() => void removeOne()} disabled={busy} /> : null} />
  );
}
