// Add a place: pick the city first, then been or someday, a month and a few words.
import { useState } from 'react';
import { Alert, Platform, ScrollView } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { KeyboardAvoid } from '../../src/components/KeyboardAvoid';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { CityPicker, TextButton } from '../../src/components/map/Bits';
import { PlaceForm, type PlaceDraft } from '../../src/components/map/PlaceFields';
import { useT } from '../../src/i18n';
import { cityFrom, type City, type CityParams } from '../../src/lib/cities';
import { friendlyError } from '../../src/lib/errors';
import { goBack } from '../../src/lib/goBack';
import { savePlace, useRefreshMap, useWorld } from '../../src/lib/mapApi';
import { showMapToast } from '../../src/lib/mapStore';
import { useReleasedExit } from '../../src/lib/useReleasedExit';
import { usePeople } from '../../src/lib/visitHooks';
import { uuidv7 } from '../../src/sync/uuidv7';
import { Body, H1, Screen } from '../../src/ui';

export default function AddPlace() {
  const t = useT();
  const given = cityFrom(useLocalSearchParams<CityParams>());
  const { partner } = usePeople();
  const world = useWorld().data;
  const refresh = useRefreshMap();
  const [id] = useState(uuidv7); // once per page, so a retried save is the same place
  const [city, setCity] = useState<City | null>(given);
  const [draft, setDraft] = useState<PlaceDraft>({ kind: 'been', month: null, note: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const leave = useReleasedExit(!!draft.note.trim() || busy, (discard) => {
    if (busy) return;
    Alert.alert(t('map.place.discard'), t('map.place.discardBody'), [{ text: t('map.place.keep'), style: 'cancel' }, { text: t('map.place.discardYes'), style: 'destructive', onPress: discard }]);
  });
  if (!city) {
    return (
      <Screen>
        <KeyboardAvoid behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
          <ScrollView keyboardShouldPersistTaps="handled">
            <BackRow />
            <H1>{t('map.place.where')}</H1>
            <CityPicker onPick={setCity} autoFocus />
          </ScrollView>
        </KeyboardAvoid>
      </Screen>
    );
  }
  const already = world?.places.some((p) => p.city_id === city.id && p.kind === draft.kind);
  const save = async () => {
    if (busy) return;
    setBusy(true); setError(null);
    try {
      await savePlace({ id, city, kind: draft.kind, month: draft.month, note: draft.note.trim() || null });
      showMapToast({ text: t('map.toast.on', { city: city.label }) });
      void refresh();
      leave(goBack);
    } catch (e) { setError(friendlyError(e)); } finally { setBusy(false); }
  };
  return (
    <PlaceForm title={city.label} region={city.region} partner={partner} draft={draft} onChange={setDraft} busy={busy} error={error} saveTitle={t('map.save')} onSave={() => void save()}
      above={already ? <Body>{t('map.place.already', { city: city.label })}</Body> : null}
      below={given ? null : <TextButton title={t('map.city.change')} onPress={() => setCity(null)} disabled={busy} />} />
  );
}
