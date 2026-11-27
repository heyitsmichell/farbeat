// "About you" form, shared by onboarding and Settings > You.
// TODO(location): add a "Share my weather" toggle once expo-location is installed (profiles.weather_lat/lon via roundCoord). Not installed today, so omitted.
import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { useMyProfile, useUpdateMyProfile } from '../lib/phase2Hooks';
import { deviceTimezone } from '../lib/profile';
import { friendlyError } from '../lib/errors';
import { Body, Button, Caption, Chip } from '../ui';
import { useTheme } from '../theme/useTheme';
import { fonts, radii, spacing } from '../theme/tokens';

const PRESETS: [string, string][] = [['22:30', '06:30'], ['23:30', '07:30'], ['00:30', '08:30']];
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export function ProfileForm({ submitLabel, onSaved }: { submitLabel: string; onSaved?: () => void }) {
  const { c } = useTheme();
  const { data: profile } = useMyProfile();
  const update = useUpdateMyProfile();
  const [name, setName] = useState(profile?.display_name ?? '');
  const [start, setStart] = useState(profile?.sleep_start?.slice(0, 5) ?? '23:30');
  const [end, setEnd] = useState(profile?.sleep_end?.slice(0, 5) ?? '07:30');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const tz = deviceTimezone();
  const timesOk = HHMM.test(start) && HHMM.test(end);
  const valid = name.trim().length > 0 && timesOk;
  const input = { backgroundColor: c.surfaceAlt, color: c.text, borderRadius: radii.md, padding: spacing.md, fontSize: 17, fontFamily: fonts.semibold } as const;

  const save = async () => {
    setErr(null); setBusy(true);
    try {
      await update({ display_name: name, sleep_start: start, sleep_end: end, ...(tz ? { timezone: tz } : {}) });
      onSaved?.();
    } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  };

  return (
    <View style={{ gap: spacing.lg, marginTop: spacing.lg }}>
      <View style={{ gap: spacing.xs }}>
        <Body>Your name</Body>
        <Caption>What your person calls you.</Caption>
        <TextInput value={name} onChangeText={setName} maxLength={40} autoCapitalize="words" placeholder="Your name" placeholderTextColor={c.textMuted} accessibilityLabel="Your name" style={input} />
      </View>
      <View style={{ gap: spacing.sm }}>
        <Body>When you sleep</Body>
        <Caption>No buzzing while you are asleep.</Caption>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          {PRESETS.map(([s, e]) => (
            <Chip key={s} label={`${s} to ${e}`} selected={start === s && end === e} onPress={() => { setStart(s); setEnd(e); }} />
          ))}
        </View>
        <View style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'center' }}>
          <TextInput value={start} onChangeText={setStart} maxLength={5} placeholder="23:30" placeholderTextColor={c.textMuted} accessibilityLabel="Bedtime, 24-hour HH:MM" style={[input, { flex: 1 }]} />
          <Text style={{ color: c.textMuted, fontFamily: fonts.semibold }}>to</Text>
          <TextInput value={end} onChangeText={setEnd} maxLength={5} placeholder="07:30" placeholderTextColor={c.textMuted} accessibilityLabel="Wake time, 24-hour HH:MM" style={[input, { flex: 1 }]} />
        </View>
        {!timesOk ? <Caption>Use 24-hour times like 23:30.</Caption> : null}
      </View>
      {tz ? (
        <View style={{ gap: spacing.xs }}>
          <Body>{`Your time zone: ${tz}`}</Body>
          <Caption>This updates by itself when you travel.</Caption>
        </View>
      ) : null}
      {err ? <Body style={{ color: c.warning }}>{err}</Body> : null}
      <Button title={submitLabel} onPress={save} disabled={busy || !valid} />
    </View>
  );
}
