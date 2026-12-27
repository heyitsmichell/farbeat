// Today card shown when the phone's time zone differs from the saved one and the user does not auto-follow.
// Self-contained: reads the shared state raised by useTimezoneWatcher (Gate) and renders null when there is nothing to show.
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Check, Globe } from 'lucide-react-native';
import { Button } from '../ui';
import { useTheme } from '../theme/useTheme';
import { fonts, radii, spacing } from '../theme/tokens';
import { useMyCouple } from '../lib/AppProvider';
import { useUpdateMyProfile } from '../lib/phase2Hooks';
import { offsetDescription } from '../lib/time';
import { cityOf, getFollowTz, setFollowTz, setKeptFor, setTzUi, useTzUi } from '../lib/timezoneSync';

export function TimezoneBanner() {
  const { c, mode } = useTheme();
  const ui = useTzUi();
  const { data: pair } = useMyCouple();
  const update = useUpdateMyProfile();
  const [follow, setFollow] = useState(() => getFollowTz() ?? true);
  const [busy, setBusy] = useState(false);

  // Status lines are one-time: fade away after a few seconds.
  useEffect(() => {
    if (ui.kind !== 'status') return;
    const t = setTimeout(() => setTzUi({ kind: 'none' }), 7000);
    return () => clearTimeout(t);
  }, [ui]);

  if (ui.kind === 'none') return null;
  const lav = mode === 'light' ? '#EEE6FF' : c.lavenderTint;
  const card = { backgroundColor: lav, borderRadius: 26, borderWidth: 3, borderColor: c.edgeSoft, padding: spacing.lg, gap: spacing.sm, marginBottom: spacing.md } as const;

  if (ui.kind === 'status') {
    return (
      <View accessibilityLiveRegion="polite" style={{ ...card, flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Check size={18} color={c.success} strokeWidth={2.8} />
        <Text style={{ flex: 1, fontFamily: fonts.semibold, fontSize: 14, color: c.success }}>{ui.text}</Text>
      </View>
    );
  }

  const partner = pair?.partner?.display_name?.trim() || 'your person';
  const city = cityOf(ui.device);
  const oldCity = cityOf(ui.old);
  const now = new Date();
  const run = async (accept: boolean) => {
    setBusy(true);
    try {
      setFollowTz(accept ? follow : false); // keeping the old zone means not auto-following
      if (accept) {
        await update({ timezone: ui.device });
        setTzUi({ kind: 'status', text: follow ? `Updated to ${city}. Farbeat will follow your phone from now on.` : `Updated to ${city}.` });
      } else {
        setKeptFor(ui.device);
        setTzUi({ kind: 'status', text: `Keeping ${oldCity}. We won’t ask again for ${city}.` });
      }
    } catch (e) {
      console.warn('[tz] update failed', e);
      setTzUi({ kind: 'status', text: 'Could not update just now. We will try again next time you open Farbeat.' });
    } finally { setBusy(false); }
  };

  return (
    <View style={card}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Globe size={22} color={c.link} strokeWidth={2.2} />
        <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ flex: 1, fontFamily: fonts.display, fontSize: 20, color: c.text }}>Looks like you’re in {city} now</Text>
      </View>
      <Text style={{ fontFamily: fonts.body, fontSize: 14, lineHeight: 21, color: c.textMuted }}>
        Your phone says {ui.device.replace(/_/g, ' ')} ({offsetDescription(now, ui.device)}). Farbeat still thinks {oldCity}, so {partner} sees the wrong sky and your morning voice would wake you at the wrong hour.
      </Text>
      <Button title={`Update to ${city}`} onPress={() => void run(true)} disabled={busy} />
      <Button title={`Keep ${oldCity}`} variant="ghost" onPress={() => void run(false)} disabled={busy} />
      <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: follow }} onPress={() => setFollow((f) => !f)} hitSlop={8}
        style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xs }}>
        <View style={{ width: 22, height: 22, borderRadius: 7, borderWidth: 2, borderColor: c.link, backgroundColor: follow ? c.link : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
          {follow ? <Check size={14} color={c.onPrimary} strokeWidth={3} /> : null}
        </View>
        <Text style={{ flex: 1, fontFamily: fonts.medium, fontSize: 14, color: c.text }}>Follow my phone’s time zone automatically</Text>
      </Pressable>
    </View>
  );
}
