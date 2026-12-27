// "About you" form, shared by onboarding and Settings > You.
// NOTE (pending, QA-B14): add a "Share my weather" toggle once expo-location is installed (profiles.weather_lat/lon via roundCoord). Not installed today, so omitted.
import { Fragment, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { useMyProfile, useUpdateMyProfile } from '../lib/phase2Hooks';
import { deviceTimezone } from '../lib/profile';
import { placeFromTz } from '../lib/place';
import { offsetDescription, parseClock } from '../lib/time';
import { formatClockMinutes, useUses24h } from '../lib/clockFormat';
import { toHHMM } from '../lib/timePicker';
import { TimePickerSheet } from './TimePickerSheet';
import { CityRow } from './CityRow';
import { friendlyError } from '../lib/errors';
import { Body, Button, Caption, Chip } from '../ui';
import { useTheme } from '../theme/useTheme';
import { fonts, radii, spacing } from '../theme/tokens';

const PRESETS: [string, string][] = [['22:30', '06:30'], ['23:30', '07:30'], ['00:30', '08:30']];
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export function ProfileForm({ submitLabel, onSaved, askCity, keepTimezone }: { submitLabel: string; onSaved?: () => void; askCity?: boolean;
  /** Show and keep the saved time zone; the phone's is only used when there is none (QA-P2-308). */
  keepTimezone?: boolean }) {
  const { c } = useTheme();
  const { data: profile } = useMyProfile();
  const update = useUpdateMyProfile();
  const [name, setName] = useState(profile?.display_name ?? '');
  const [start, setStart] = useState(profile?.sleep_start?.slice(0, 5) ?? '23:30');
  const [end, setEnd] = useState(profile?.sleep_end?.slice(0, 5) ?? '07:30');
  const use24 = useUses24h();
  const [open, setOpen] = useState<'bedtime' | 'wake' | null>(null);
  const fmt = (t: string) => formatClockMinutes(parseClock(t), use24);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const saved = keepTimezone ? profile?.timezone : null;
  const tz = saved || deviceTimezone();
  const timesOk = HHMM.test(start) && HHMM.test(end);
  const valid = name.trim().length > 0 && timesOk;
  const input = { backgroundColor: c.surfaceAlt, color: c.text, borderRadius: radii.md, padding: spacing.md, fontSize: 17, fontFamily: fonts.semibold } as const;

  const save = async () => {
    setErr(null); setBusy(true);
    try {
      await update({ display_name: name, sleep_start: start, sleep_end: end, ...(tz && !saved ? { timezone: tz } : {}) });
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
            <Chip key={s} label={`${fmt(s)} to ${fmt(e)}`} selected={start === s && end === e} onPress={() => { setStart(s); setEnd(e); }} />
          ))}
        </View>
        <View style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'center' }}>
          {([['bedtime', start, 'Bedtime'], ['wake', end, 'Wake time']] as const).map(([k, v, label], i) => (
            <Fragment key={k}>
              {i === 1 ? <Text style={{ color: c.textMuted, fontFamily: fonts.semibold }}>to</Text> : null}
              <Pressable onPress={() => setOpen(k)} accessibilityRole="button" accessibilityLabel={`${label}, ${fmt(v)}. Change`}
                style={[input, { flex: 1, borderWidth: 2, borderColor: open === k ? c.primary : 'transparent' }]}>
                <Text style={{ color: c.text, fontSize: 17, fontFamily: fonts.semibold }}>{fmt(v)}</Text>
              </Pressable>
            </Fragment>
          ))}
        </View>
      </View>
      <TimePickerSheet
        visible={open !== null} kind={open ?? 'bedtime'} use24={use24} value={parseClock(open === 'wake' ? end : start)}
        onCancel={() => setOpen(null)}
        onDone={(m) => { (open === 'wake' ? setEnd : setStart)(toHHMM(m)); setOpen(null); }} />
      {tz ? (
        <View style={{ gap: spacing.xs }}>
          <Body>{`Your time zone: ${tz ? [placeFromTz(tz), offsetDescription(new Date(), tz)].filter(Boolean).join(", ") : "not set"}`}</Body>
          <Caption>When you travel, we’ll ask before changing it.</Caption>
        </View>
      ) : null}
      {askCity ? <CityRow /> : null}
      {err ? <Body style={{ color: c.warning }}>{err}</Body> : null}
      <Button title={submitLabel} onPress={save} disabled={busy || !valid} />
    </View>
  );
}
