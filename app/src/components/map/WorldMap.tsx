// The drawn world: sea, land, both homes, the line between them, and a pin for every city. It needs no connection and no map service.
import { useMemo } from 'react';
import { Pressable, Text, useWindowDimensions, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Star } from 'lucide-react-native';
import land from '../../data/land.json';
import { useT, type TFn } from '../../i18n';
import { headlineOf, pinsOf, type World } from '../../lib/mapLogic';
import { buildScene, landPath, NAME_SEP, placeLabels, readLand, type Marker, type MarkerKind, type Ring, type Scene, type Size } from '../../lib/mapGeometry';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii } from '../../theme/tokens';
import { HeartIcon } from '../icons';
import { Mochi } from '../Mochi';
import { useMochiColours } from '../../lib/mochiColours';

const LAND = { light: '#FFFDF8', dark: '#5B4D78', oled: '#3A3148' } as const;
const STAR = { fill: '#FFE7A8', ink: '#7A5A1E' };

let rings: Ring[] | null = null;
const landRings = () => (rings ??= readLand(land));

export function sceneOf(w: World, size: Size): Scene {
  const t = w.trip;
  const home = [w.mine, w.theirs].find((h) => h && h.label === t?.place);
  const at = t?.under_way ? (t.lat !== null && t.lon !== null && t.label ? { label: t.label, lat: t.lat, lon: t.lon } : home ?? null) : null;
  return buildScene({ mine: w.mine, theirs: w.theirs, pins: pinsOf(w.places), together: at, size });
}

/** Everything the picture says, in words. */
export function mapSummary(w: World, partner: string | null, t: TFn): string {
  const head = headlineOf(w);
  const pins = pinsOf(w.places);
  const been = pins.filter((p) => p.kind === 'been').length;
  const someday = pins.length - been;
  const parts: string[] = [t('map.spoken.title')];
  if (head.kind === 'together') parts.push(t('map.spoken.together', { city: head.place }));
  if (w.mine) parts.push(t('map.spoken.mine', { city: w.mine.label }));
  if (w.theirs) parts.push(partner ? t('map.spoken.theirsName', { name: partner, city: w.theirs.label }) : t('map.spoken.theirsThey', { city: w.theirs.label }));
  parts.push(`${t('map.spoken.been', { count: been })}${someday ? ` ${t('map.spoken.someday', { count: someday })}` : ''}.`);
  return parts.join(' ');
}

function markerLabel(m: Marker, partner: string | null, t: TFn): string {
  const city = m.label ?? '';
  const more = m.pins.length && m.kind !== 'been' && m.kind !== 'someday' && m.kind !== 'group' ? ` ${t('map.spoken.more', { count: m.pins.length })}` : '';
  switch (m.kind) {
    case 'been': return t('map.spoken.pinBeen', { city });
    case 'someday': return t('map.spoken.pinSomeday', { city });
    case 'group': return t('map.spoken.group', { count: m.pins.length });
    case 'me': return t('map.spoken.home', { city }) + more;
    case 'them': return (partner ? t('map.spoken.homeName', { city, name: partner }) : t('map.spoken.homeThey', { city })) + more;
    case 'both': return t('map.spoken.homeBoth', { city }) + more;
    case 'together': return t('map.spoken.together', { city }) + more;
  }
}

const HOME = 40;
const PIN = 30;
const radius = (k: MarkerKind) => (k === 'been' || k === 'someday' || k === 'group' ? PIN / 2 : HOME / 2 + 2);

/** `onMarker` missing: only a picture (the tile on Us, the unfolded preview). */
export function WorldMap({ world, partner, size, onMarker, plain }: { world: World; partner: string | null; size: Size; onMarker?: (m: Marker) => void; plain?: boolean }) {
  const t = useT();
  const { c, mode } = useTheme();
  const { fontScale } = useWindowDimensions();
  // Read once here for every pin, not once per pin.
  const mochi = useMochiColours();
  const { width, height } = size;
  const scene = useMemo(() => sceneOf(world, { width, height }), [world, width, height]);
  const { cx, cy, scale } = scene.view;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const path = useMemo(() => landPath(landRings(), scene.view), [cx, cy, scale, width, height]);
  // QA-P2-361: each home label starts with who lives there, so matching or close Mochi colours still read.
  const names = useMemo(() => ({ me: t('map.tag.you'), them: partner?.trim() || undefined, both: t('map.tag.both') }), [t, partner]);
  const labels = useMemo(() => (plain ? [] : placeLabels(scene.markers, { width, height }, radius, fontScale, names)), [scene, plain, width, height, fontScale, names]);
  const sea = mode === 'oled' ? c.surface : c.sky;

  return (
    <View style={{ width, height, backgroundColor: sea, overflow: 'hidden', borderRadius: plain ? radii.input : radii.lg }}>
      <View pointerEvents="none" accessible={!plain} accessibilityRole="image" accessibilityLabel={plain ? undefined : mapSummary(world, partner, t)}
        accessibilityElementsHidden={plain} importantForAccessibility={plain ? 'no-hide-descendants' : 'yes'} style={{ position: 'absolute', top: 0, left: 0, width, height }}>
        <Svg width={width} height={height}>
          <Path d={path} fill={LAND[mode]} fillRule="evenodd" />
          {scene.line ? <Path d={scene.line} fill="none" stroke={c.primary} strokeWidth={plain ? 1.8 : 2.6} strokeDasharray={plain ? '1 5' : '1 8'} strokeLinecap="round" /> : null}
        </Svg>
      </View>
      {labels.map((l) => (
        <View key={l.key} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
          style={{ position: 'absolute', left: l.x, top: l.y, width: l.width, height: l.height, borderRadius: l.height / 2, backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center', opacity: 0.94 }}>
          {l.name ? (
            <Text numberOfLines={1} maxFontSizeMultiplier={1.6} style={{ fontFamily: fonts.semibold, fontSize: 12, color: c.text }}>
              <Text style={{ fontFamily: fonts.bold }}>{l.name}</Text>{l.text ? `${NAME_SEP}${l.text}` : ''}
            </Text>
          ) : (
            <Text numberOfLines={1} maxFontSizeMultiplier={1.6} style={{ fontFamily: fonts.bold, fontSize: 12, color: c.text }}>{l.text}</Text>
          )}
        </View>
      ))}
      {scene.markers.map((m) => <Pin key={m.key} marker={m} plain={plain} mochiMe={mochi.me} mochiThem={mochi.them} label={markerLabel(m, partner, t)} onPress={onMarker && (m.pins.length > 0 || m.kind === 'me' || m.kind === 'both') ? () => onMarker(m) : undefined} />)}
    </View>
  );
}

function Pin({ marker: m, label, onPress, plain, mochiMe, mochiThem }: { marker: Marker; label: string; onPress?: () => void; plain?: boolean; mochiMe: string; mochiThem: string }) {
  const { c } = useTheme();
  const home = radius(m.kind) > PIN / 2;
  const k = plain ? 0.6 : 1;
  const wide = m.kind === 'both' || m.kind === 'together' ? HOME * 1.5 : HOME;
  const box = { w: Math.max(plain ? 0 : 44, (home ? wide : PIN) * k), h: Math.max(plain ? 0 : 44, (home ? HOME : PIN) * k) };
  const face = home ? (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: wide * k, height: HOME * k, borderRadius: HOME, backgroundColor: c.surface, borderWidth: plain ? 1.5 : 2, borderColor: c.primary, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
      {(m.kind === 'me' ? [mochiMe] : m.kind === 'them' ? [mochiThem] : [mochiMe, mochiThem]).map((color, i) => <View key={i} style={{ marginLeft: i ? -4 : 0 }}><Mochi size={26 * k} color={color} still /></View>)}
    </View>
  ) : (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: PIN * k, height: PIN * k, borderRadius: PIN, backgroundColor: c.surface, borderWidth: 1.5, borderColor: c.border, alignItems: 'center', justifyContent: 'center' }}>
      {m.kind === 'group' ? <Text maxFontSizeMultiplier={1.2} style={{ fontFamily: fonts.bold, fontSize: 14 * k, color: c.text }}>{m.pins.length}</Text>
        : m.kind === 'been' ? <HeartIcon size={16 * k} color={c.primary} fill={c.primary} />
        : <Star size={16 * k} color={STAR.ink} fill={STAR.fill} strokeWidth={2} />}
    </View>
  );
  const badge = home && m.pins.length && !plain ? (
    <View style={{ position: 'absolute', top: -2, right: 0, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center' }}>
      <Text maxFontSizeMultiplier={1} style={{ fontFamily: fonts.bold, fontSize: 11, color: c.onPrimary }}>{m.pins.length}</Text>
    </View>
  ) : null;
  const style = { position: 'absolute', left: m.x - box.w / 2, top: m.y - box.h / 2, width: box.w, height: box.h, alignItems: 'center', justifyContent: 'center' } as const;
  if (plain) return <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={style}>{face}</View>;
  if (!onPress) return <View accessible accessibilityLabel={label} style={style}>{face}{badge}</View>;
  return <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} android_ripple={{ color: 'transparent' }} style={({ pressed }) => [style, { opacity: pressed ? 0.7 : 1 }]}>{face}{badge}</Pressable>;
}
