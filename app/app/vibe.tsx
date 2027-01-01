// Deep link farbeat://vibe — opens the vibe sheet (widget tap target).
import { useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { KeyboardAvoid } from '../src/components/KeyboardAvoid';
import { useQuery } from '@tanstack/react-query';
import { useAuth, useMyCouple } from '../src/lib/AppProvider';
import { fetchLatestVibes, sendVibe } from '../src/lib/data';
import { Button, IconButton, PressableScale, Screen } from '../src/ui';
import { Mochi } from '../src/components/Mochi';
import { CloseIcon } from '../src/components/icons';
import { useTheme } from '../src/theme/useTheme';
import { fonts, radii, spacing, VIBES, VIBE_META, vibeLabels, vibePhrases, type Vibe } from '../src/theme/tokens';
import { haptics } from '../src/theme/haptics';
import { agoLabel } from '../src/lib/time';
import { useMochiColours } from '../src/lib/mochiColours';
import { qk } from '../src/sync/realtime';
import { goBack } from '../src/lib/goBack';

export default function VibeSheet() {
  const { c, mode } = useTheme();
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const { themWear } = useMochiColours();
  const [picked, setPicked] = useState<Vibe | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const cid = pair?.couple.id;
  const userId = session?.user.id ?? '';
  const vibes = useQuery({ queryKey: cid ? qk.vibes(cid) : ['vibes'], queryFn: () => fetchLatestVibes(cid!), enabled: !!cid });
  const theirs = vibes.data?.find((v) => v.user_id !== userId);
  const partnerName = pair?.partner?.display_name ?? 'Your person';

  const share = async () => {
    if (!picked || !pair || !session || busy) return;
    setBusy(true);
    try {
      haptics.vibeSent();
      await sendVibe(pair.couple.id, session.user.id, picked, note.trim() || undefined);
      goBack();
    } finally { setBusy(false); }
  };

  return (
    <Screen>
      <KeyboardAvoid behavior="padding" style={{ flex: 1 }}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 14, paddingBottom: spacing.lg }} keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <IconButton icon={CloseIcon} label="Close" onPress={() => goBack()} />
          <Text style={{ flexShrink: 1, fontFamily: fonts.semibold, fontSize: 13, color: c.textMuted }}>{`${partnerName} sees this right away`}</Text>
        </View>

        <Text accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 30, lineHeight: 38, color: c.text }} maxFontSizeMultiplier={1.3}>How’s your heart right now?</Text>

        {theirs ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: c.surface, borderRadius: radii.md, paddingVertical: 10, paddingHorizontal: 14,
            shadowColor: c.shadow, shadowOpacity: 0.08, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 2 }}>
            <Mochi mood={VIBE_META[theirs.vibe].mood} color={VIBE_META[theirs.vibe].body} wear={themWear} size={44} still />
            <Text style={{ flex: 1, fontFamily: fonts.medium, fontSize: 14, color: c.text }}>
              {`${partnerName} `}<Text style={{ fontFamily: fonts.bold, color: c.link }}>{vibePhrases[theirs.vibe]}</Text>{` · ${agoLabel(theirs.created_at, new Date())}`}
            </Text>
          </View>
        ) : null}

        <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
          {VIBES.map((v) => {
            const m = VIBE_META[v]; const on = picked === v;
            return (
              <View key={v} style={{ width: '48%', flexGrow: 1 }}>
                <PressableScale haptic accessibilityRole="radio" accessibilityLabel={vibeLabels[v]} accessibilityState={{ selected: on, checked: on }} onPress={() => setPicked(v)}
                  style={{ alignItems: 'center', gap: 6, paddingTop: 14, paddingBottom: 12, paddingHorizontal: 8, borderRadius: radii.sticker, backgroundColor: c[m.tint], borderWidth: 3,
                    borderColor: on ? c.primary : c.edgeSoft, transform: [{ translateY: on ? -2 : 0 }],
                    shadowColor: c.primary, shadowOpacity: on ? 0.2 : 0, shadowRadius: 0, shadowOffset: { width: 0, height: on ? 3 : 0 }, elevation: on ? 3 : 0 }}>
                  <Mochi mood={m.mood} color={m.body} size={78} still={!on} />
                  <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{vibeLabels[v]}</Text>
                </PressableScale>
              </View>
            );
          })}
        </View>

        <View style={{ gap: 6 }}>
          <Text style={{ fontFamily: fonts.semibold, fontSize: 13, color: c.textMuted }}>Add a little note (optional)</Text>
          <TextInput value={note} onChangeText={setNote} maxLength={140} accessibilityLabel="Add a little note, optional" placeholder={'thinking about our Sunday walk…'} placeholderTextColor={c.textMuted}
            style={{ borderWidth: 2, borderColor: c.border, borderRadius: radii.input, paddingHorizontal: 14, paddingVertical: 12, fontFamily: fonts.medium, fontSize: 15, color: c.text, backgroundColor: c.surface }} />
        </View>
      </ScrollView>
      <View style={{ paddingTop: 8, flexShrink: 0 }}>
        <Button title={picked ? `Share “${vibeLabels[picked]}”` : 'Pick a feeling'} onPress={share} disabled={!picked || busy} />
      </View>
      </KeyboardAvoid>
    </Screen>
  );
}
