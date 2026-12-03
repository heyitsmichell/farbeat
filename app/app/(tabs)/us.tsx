import { ScrollView, Text, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { Images } from 'lucide-react-native';
import { useMyCouple } from '../../src/lib/AppProvider';
import { useAnchorTz } from '../../src/lib/momentsHooks';
import { monthKey, monthName, recapMonth } from '../../src/lib/recap';
import { CargoBoxIcon, HeartIcon, VaultIcon } from '../../src/components/icons';
import { PressableScale, Reveal, Screen, StickerTile, TileIcon, TileText, type AnyIcon, type Pastel } from '../../src/ui';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, spacing } from '../../src/theme/tokens';

export default function Us() {
  const { c } = useTheme();
  const router = useRouter();
  const { data: pair } = useMyCouple();
  const tz = useAnchorTz();
  const rm = tz ? recapMonth(new Date(), tz) : null;
  const name = pair?.partner?.display_name ?? 'them';

  const tile = (o: { label: string; caption: string; a11y: string; pastel: Pastel; icon: AnyIcon; onPress: () => void; tilt?: number; minHeight?: number; flex?: number }) => {
    const Icon = o.icon;
    return (
      <PressableScale onPress={o.onPress} haptic accessibilityLabel={o.a11y} accessibilityRole="link" containerStyle={{ flex: o.flex ?? 1, transform: o.tilt ? [{ rotate: `${o.tilt}deg` }] : undefined }} style={{ flex: 1 }}>
        <StickerTile pastel={o.pastel} style={{ flex: 1, minHeight: o.minHeight ?? 96, padding: spacing.md, justifyContent: 'space-between', gap: 6 }}>
          <TileIcon icon={Icon} />
          <View>
            <TileText style={{ fontFamily: fonts.bold, fontSize: 16 }}>{o.label}</TileText>
            <TileText style={{ fontFamily: fonts.medium, fontSize: 13 }}>{o.caption}</TileText>
          </View>
        </StickerTile>
      </PressableScale>
    );
  };

  return (
    <Screen tabbed style={{ padding: 0 }}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.xl }}>
        <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 34, color: c.text, paddingTop: spacing.lg, paddingBottom: spacing.md }}>Us</Text>
        <Reveal index={0}>
          <View style={{ gap: 12 }}>
            <View style={{ flexDirection: 'row', gap: 12 }}>
              {tile({ label: 'Memories', caption: 'Your shared timeline', a11y: 'Memories', pastel: 'butter', icon: Images, onPress: () => router.push('/memories' as Href), tilt: -0.8, minHeight: 150, flex: 1.2 })}
              <View style={{ flex: 1, gap: 12 }}>
                {rm ? tile({ label: `${monthName(rm.month0)}, together`, caption: 'Your month, on one card', a11y: `${monthName(rm.month0)}, together. Open your month`, pastel: 'blush', icon: HeartIcon, tilt: 0.8, onPress: () => router.push({ pathname: '/recap', params: { m: monthKey(rm.year, rm.month0) } } as never) }) : null}
                {tile({ label: 'Vault', caption: 'Date ideas, matched', a11y: 'Date Vault', pastel: 'lavender', icon: VaultIcon, onPress: () => router.push('/vault' as Href), minHeight: 84 })}
              </View>
            </View>
            {tile({ label: 'What the plane carried', caption: 'Small things picked up along the way', a11y: 'What the plane carried. Open the cargo shelf', pastel: 'sky', icon: CargoBoxIcon, onPress: () => router.push('/cargo' as Href), tilt: 0.6, minHeight: 84 })}
            {tile({ label: 'Our dates', caption: 'Together since, birthdays', a11y: 'Our dates', pastel: 'butter', icon: HeartIcon, onPress: () => router.push('/our-dates' as Href), tilt: 0.5, minHeight: 84 })}
            {tile({ label: `Things ${name} likes`, caption: 'For gifts and dates', a11y: `Things ${name} likes`, pastel: 'mint', icon: HeartIcon, onPress: () => router.push('/wishlist' as Href), tilt: -0.5, minHeight: 84 })}
          </View>
        </Reveal>
      </ScrollView>
    </Screen>
  );
}
