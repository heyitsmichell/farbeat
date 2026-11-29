// Cargo shelf: "What the plane carried". Small paper keepsakes earned together; nothing here is ever lost or expires.
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth, useMyCouple } from '../src/lib/AppProvider';
import { CARGO_LABEL, cargoReason, cargoTotal, countLabel, isCargoKind, type CargoGroup } from '../src/lib/moments4b';
import { useCargo } from '../src/lib/moments4bHooks';
import { CargoIcon } from '../src/components/CargoIcons';
import { BackIcon, CargoBoxIcon } from '../src/components/icons';
import { Body, Caption, Card, EmptyState, H1, IconButton, LoadingSkeleton, PressableScale, Reveal, Screen } from '../src/ui';
import { useTheme } from '../src/theme/useTheme';
import { fonts, radii, spacing } from '../src/theme/tokens';

const label = (kind: string) => (isCargoKind(kind) ? CARGO_LABEL[kind] : 'keepsake');
const day = (iso: string) => new Date(iso).toLocaleDateString('en', { month: 'short', day: 'numeric', year: 'numeric' });

export default function Cargo() {
  const { c } = useTheme();
  const router = useRouter();
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const { items, groups, isLoading } = useCargo();
  const [open, setOpen] = useState<string | null>(null);
  const me = session?.user.id;
  const partner = pair?.partner?.display_name ?? 'Your person';
  const sel: CargoGroup | undefined = groups.find((g) => g.kind === open);

  return (
    <Screen style={{ padding: 0 }}>
      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxl }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.sm }}>
          <IconButton icon={BackIcon} label="Back" role="link" onPress={() => router.back()} />
          <H1 style={{ marginBottom: 0, flex: 1, flexShrink: 1 }}>What the plane carried</H1>
        </View>
        {isLoading ? <LoadingSkeleton rows={2} /> : !items.length ? (
          <EmptyState icon={CargoBoxIcon} text="Nothing aboard yet. Answer this week's question together and the plane picks something up." />
        ) : (
          <>
            <Body muted>{`${cargoTotal(items)} small ${cargoTotal(items) === 1 ? 'thing' : 'things'} picked up along the way.`}</Body>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing.md, marginTop: spacing.lg }}>
              {groups.map((g, i) => (
                <Reveal key={g.kind} index={i}>
                  <PressableScale onPress={() => setOpen(open === g.kind ? null : g.kind)} accessibilityLabel={`${label(g.kind)}${g.count > 1 ? `, ${g.count}` : ''}. Show details`} accessibilityState={{ selected: open === g.kind }}
                    style={{ width: 96, minHeight: 112, borderRadius: radii.card, backgroundColor: c.surface, borderWidth: open === g.kind ? 2 : 1.5, borderColor: open === g.kind ? c.primary : c.border, alignItems: 'center', justifyContent: 'center', gap: 4, padding: spacing.sm, transform: [{ rotate: `${((i % 3) - 1) * 1.2}deg` }] }}>
                    <CargoIcon kind={g.kind} size={52} />
                    <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: c.text, textAlign: 'center' }}>{label(g.kind)}</Text>
                    {g.count > 1 ? <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: c.link }}>{countLabel(g.count)}</Text> : null}
                  </PressableScale>
                </Reveal>
              ))}
            </View>
            {sel ? (
              <Card quiet style={{ marginTop: spacing.lg }}>
                <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 20, color: c.text, marginBottom: spacing.sm }}>{label(sel.kind)}</Text>
                {sel.items.map((it) => (
                  <View key={it.id} style={{ paddingVertical: spacing.xs }}>
                    <Body>{cargoReason(it.reason)}</Body>
                    <Caption>{`${day(it.earned_at)}${it.earned_by ? ` · ${it.earned_by === me ? 'you' : partner}` : ''}`}</Caption>
                  </View>
                ))}
              </Card>
            ) : null}
          </>
        )}
      </ScrollView>
    </Screen>
  );
}
