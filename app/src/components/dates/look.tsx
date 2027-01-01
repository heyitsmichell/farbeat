// How each date looks: its pastel, its small icon and its drawing. Dates without a drawing show the two mochis.
import { View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { BookOpen, CookingPot, Footprints, Gift, Landmark, Mail, Map, MessageCircle, Music, Pencil, ShoppingBasket, ShoppingBag, Sparkles, type LucideIcon } from 'lucide-react-native';
import { Mochi } from '../Mochi';
import { useTileInk, type Pastel } from '../../ui';
import { DRAWINGS, INK, line } from './art';
import { useMochiColours } from '../../lib/mochiColours';

const LOOKS: Record<string, [Pastel, LucideIcon]> = {
  'walk-my-city': ['sky', Footprints], 'taste-test': ['butter', ShoppingBag], 'question-night': ['lavender', MessageCircle],
  'portrait-swap': ['butter', Pencil], 'two-city-picnic': ['mint', ShoppingBasket], 'read-to-me': ['sky', BookOpen],
  'same-dish': ['blush', CookingPot], 'museum-night': ['lavender', Landmark], 'time-capsule': ['butter', Mail],
  'dream-trip': ['sky', Map], 'show-and-tell': ['mint', Gift], soundtrack: ['blush', Music],
};

export function kitLook(slug: string | null): { pastel: Pastel; icon: LucideIcon } {
  const [pastel, icon] = (slug && LOOKS[slug]) || ['butter' as const, Sparkles];
  return { pastel, icon };
}

export function MochiPair({ size, gap = 12 }: { size: number; gap?: number }) {
  const { me: mochiMe, them: mochiThem, meWear, themWear } = useMochiColours();
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ flexDirection: 'row', gap }}>
      <Mochi size={size} color={mochiThem} wear={themWear} still />
      <Mochi size={size} color={mochiMe} wear={meWear} still />
    </View>
  );
}

/** Fixed colours: a drawing on a sticker is the same in every look, like the mochis. */
export function KitArt({ slug, width = 240 }: { slug: string | null; width?: number }) {
  // Strokes with no fill behind them take the tile's ink, so they still show on the dark looks.
  const ink = useTileInk();
  const open = { ...line, stroke: ink };
  const drawing = slug && Object.prototype.hasOwnProperty.call(DRAWINGS, slug) ? DRAWINGS[slug] : null;
  if (!drawing && slug !== 'taste-test' && slug !== 'two-city-picnic') return <MochiPair size={76} gap={24} />;
  return (
    // The limit sits on the outer box: on the same box as aspectRatio, the height came from the full width (QA-P2-241).
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width, maxWidth: '100%' }}>
      <View style={{ width: '100%', aspectRatio: 250 / 150 }}>
        <Svg width="100%" height="100%" viewBox="0 0 250 150">
          {drawing ? drawing({ line, open, ink }) : slug === 'taste-test' ? (
            <>
              <Path d="M28 62 L68 58 L74 130 L34 133 Z" fill="#CFE6FF" {...line} />
              <Circle cx={52} cy={94} r={10} fill="#FFFFFF" {...line} />
              <Path d="M104 34 C104 2 154 2 154 34" fill="none" {...open} />
              <Path d="M86 32 L172 32 L180 132 L76 130 Z" fill="#E9BD8C" {...line} />
              <Path d="M88 34 L100 46 L112 34 L124 46 L136 34 L148 46 L160 34" fill="none" {...line} />
              <Path d="M128 102 C108 88 108 74 119 74 C124 74 127 77 128 80 C129 77 132 74 137 74 C148 74 148 88 128 102 Z" fill="#FFFFFF" {...line} />
              <Path d="M198 48 L216 72 L184 68 Z" fill="#CDEBDB" {...line} />
              <Circle cx={204} cy={110} r={22} fill="#FBD0DC" {...line} />
              <Circle cx={196} cy={104} r={2.5} fill={INK} /><Circle cx={212} cy={108} r={2.5} fill={INK} /><Circle cx={202} cy={120} r={2.5} fill={INK} />
            </>
          ) : (
            <>
              <Circle cx={56} cy={42} r={18} fill="#FFE7A8" {...line} />
              <Path d="M56 10 V16 M56 68 V74 M24 42 H30 M82 42 H88 M33 19 L38 24 M74 60 L79 65 M33 65 L38 60 M74 24 L79 19" fill="none" {...open} />
              <Path d="M192 22 C176 40 192 70 224 58 C214 82 176 80 168 56 C162 38 176 22 192 22 Z" fill="#FFFFFF" {...line} />
              <Path d="M52 110 L208 98 L232 142 L28 148 Z M42 128 L220 120 M96 106 L86 146 M140 103 L142 144 M178 100 L200 143" fill="#FBD0DC" {...line} />
              <Path d="M104 82 C104 50 160 50 160 82" fill="none" {...open} />
              <Path d="M94 84 L170 84 L160 122 L104 122 Z" fill="#E9BD8C" {...line} />
              <Rect x={88} y={78} width={88} height={7} rx={2} fill={INK} />
              <Path d="M116 96 L119 112 M132 96 V112 M148 96 L145 112" fill="none" {...line} />
            </>
          )}
        </Svg>
      </View>
    </View>
  );
}
