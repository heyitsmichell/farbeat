import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Image, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View, type AccessibilityRole, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { FadeInDown, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import type { LucideIcon } from 'lucide-react-native';
import type { IconComp } from './components/icons';
import { fonts, radii, spacing, springs, type as t } from './theme/tokens';
import { useTheme } from './theme/useTheme';
import { haptics } from './theme/haptics';
import { CONTENT_MAX, useWindowClass } from './lib/windowClass';

/** Either a lucide icon or one of our own hand-drawn icons. */
export type AnyIcon = LucideIcon | IconComp;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const GRAIN = require('../assets/textures/grain.png');

/** Paper grain: tiled warm speckle at ~5%; never blocks touches. */
export function Grain({ opacity = 0.05, style }: { opacity?: number; style?: StyleProp<ViewStyle> }) {
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, style]}>
      <Image source={GRAIN} resizeMode="repeat" style={{ width: '100%', height: '100%', opacity }} />
    </View>
  );
}

/** Sticker-style offset shadow: a flat coloured slab peeking out below (a hard shadow that works on Android too). */
export function HardShadow({ color, offset = 3, radius, children, style }: { color: string; offset?: number; radius: number; children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View pointerEvents="box-none" style={[{ paddingBottom: offset }, style]}>
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: offset, bottom: 0, borderRadius: radius, backgroundColor: color }} />
      {children}
    </View>
  );
}

/** Full-screen wrapper with safe areas. Screens inside the tab bar pass `tabbed`: the bottom tab bar already pads
 *  for the home indicator / gesture bar, so adding the bottom inset here too left an empty band above it. On wide
 *  windows (R15-14) the tabs become a side rail, so the screen pads the bottom itself, and content sits in a centred
 *  column at most CONTENT_MAX wide. `wide` opts out of the column (two-pane layouts). */
export function Screen({ children, style, tabbed, wide, backdrop }: { children: React.ReactNode; style?: ViewStyle; tabbed?: boolean; wide?: boolean;
  /** Drawn edge to edge behind everything, under the status bar too. */
  backdrop?: React.ReactNode }) {
  const { c } = useTheme();
  const { rail } = useWindowClass();
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      {backdrop}
      <Grain />
      <SafeAreaView edges={tabbed && !rail ? ['top', 'left', 'right'] : ['top', 'left', 'right', 'bottom']} style={[{ flex: 1, padding: spacing.lg }, style]}>
        {wide ? children : <View style={{ flex: 1, width: '100%', maxWidth: CONTENT_MAX, alignSelf: 'center' }}>{children}</View>}
      </SafeAreaView>
    </View>
  );
}

/** Display text never breaks mid-word: wrap on word boundaries only. */
export const NO_BREAK = { lineBreakStrategyIOS: 'standard', textBreakStrategy: 'simple' } as const;
/** Largest Dynamic Type / font scale for display text; body copy may grow to 2x. */
export const DISPLAY_MAX_SCALE = 1.3;
/** Small labels, and buttons and choices, stop here so they never outgrow the headings (QA-P2-232). */
export const LABEL_MAX_SCALE = 1.6;
export const CONTROL_MAX_SCALE = 1.75;

/** Screen title: Fraunces italic. */
export function H1({ children, style }: { children: React.ReactNode; style?: TextStyle }) {
  const { c } = useTheme();
  // Android scales a fixed line height less than the letters at large text (non-linear font scaling), which
  // cuts off descenders. There the font's own line height is used; at normal size nothing changes.
  const { fontScale } = useWindowDimensions();
  const roomy = Platform.OS === 'android' && fontScale > 1 ? { lineHeight: undefined } : null;
  return <Text accessibilityRole="header" maxFontSizeMultiplier={1.3} {...NO_BREAK} style={[t.h1, { color: c.text, marginBottom: spacing.md }, roomy, style]}>{children}</Text>;
}

export function Title({ children, style }: { children: React.ReactNode; style?: TextStyle }) {
  const { c } = useTheme();
  return <Text maxFontSizeMultiplier={1.3} {...NO_BREAK} style={[t.title, { color: c.text }, style]}>{children}</Text>;
}

export function Body({ children, muted, style }: { children: React.ReactNode; muted?: boolean; style?: StyleProp<TextStyle> }) {
  const { c } = useTheme();
  return <Text maxFontSizeMultiplier={2} style={[t.body, { color: muted ? c.textMuted : c.text }, style]}>{children}</Text>;
}

export function Caption({ children, style }: { children: React.ReactNode; style?: StyleProp<TextStyle> }) {
  const { c } = useTheme();
  return <Text maxFontSizeMultiplier={2} style={[t.caption, { color: c.textMuted }, style]}>{children}</Text>;
}

/** Partner's handwritten words (Caveat). Use sparingly. */
export function Hand({ children, style }: { children: React.ReactNode; style?: StyleProp<TextStyle> }) {
  const { c } = useTheme();
  return <Text maxFontSizeMultiplier={1.5} style={[t.hand, { color: c.text }, style]}>{children}</Text>;
}

/** Soft rose-tinted shadow shared by cards and tiles. */
export function softShadow(c: { shadow: string }, strength = 1): ViewStyle {
  return { shadowColor: c.shadow, shadowOpacity: 0.12 * strength, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: Math.max(1, Math.round(3 * strength)) };
}

/** R15-57 keyboard focus ring. A PressableScale without its own rounded style hands the ring to the first Card or
 * StickerTile inside it, so the ring follows that shape (and skips the Card's bottom margin). */
type FocusRingCtx = { focused: boolean; claim: () => void };
const FocusRingContext = createContext<FocusRingCtx | null>(null);
export const focusRingStyle = (color: string): ViewStyle => ({ outlineWidth: 2, outlineColor: color, outlineOffset: 2, outlineStyle: 'solid' });
function useFocusRing(): ViewStyle | null {
  const { c } = useTheme();
  const ring = useContext(FocusRingContext);
  useEffect(() => { ring?.claim(); }, [ring]);
  return ring?.focused ? focusRingStyle(c.link) : null;
}

/** Cards (radius 24). Default: white, small shadow. `quiet`: flat alt surface, no shadow, 1.5px tinted border. `outline`: white, no shadow, 1.5px border. */
export function Card({ children, style, quiet, outline }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; quiet?: boolean; outline?: boolean }) {
  const { c, mode } = useTheme();
  const base: ViewStyle = quiet || outline || mode === 'oled'
    ? { backgroundColor: quiet ? c.surfaceAlt : c.surface, borderRadius: radii.card, padding: spacing.lg, marginBottom: spacing.md, borderWidth: 1.5, borderColor: c.border }
    : { backgroundColor: c.surface, borderRadius: radii.card, padding: spacing.lg, marginBottom: spacing.md, borderWidth: 1.5, borderColor: c.border, ...softShadow(c, 0.5) };
  const ring = useFocusRing();
  return <View style={[base, style, ring]}>{children}</View>;
}

export type Pastel = 'blush' | 'butter' | 'lavender' | 'sky' | 'mint';

const INK_KEY = { blush: 'tileInkBlush', butter: 'tileInkButter', lavender: 'tileInkLavender', sky: 'tileInkSky', mint: 'tileInkMint' } as const;
const TileInkContext = createContext<string | null>(null);
/** Text colour for content inside a StickerTile: pastel ink in the dark looks, normal text in Light. Falls back to c.text outside a tile. */
export function useTileInk(): string {
  const { c } = useTheme();
  return useContext(TileInkContext) ?? c.text;
}

/** Sticker tile: pastel fill + 3px white edge. Dusk: darkened pastel fill + lighter edge + pastel text. Midnight: transparent, 1.5px pastel outline + pastel text. */
export function StickerTile({ pastel = 'butter', children, style }: { pastel?: Pastel; children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const { c, mode } = useTheme();
  const ink = mode === 'light' ? c.text : c[INK_KEY[pastel]];
  const ring = useFocusRing();
  const look: ViewStyle = mode === 'oled'
    ? { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: ink }
    : { backgroundColor: c[pastel], borderWidth: 3, borderColor: c.edgeSoft, ...softShadow(c, 0.45) };
  return (
    <TileInkContext.Provider value={ink}>
      <View style={[{ borderRadius: radii.sticker }, look, style, ring]}>{children}</View>
    </TileInkContext.Provider>
  );
}

/** Text on a StickerTile in the tile's ink. */
export function TileText({ children, style }: { children: React.ReactNode; style?: StyleProp<TextStyle> }) {
  const ink = useTileInk();
  return <Text style={[style, { color: ink }]}>{children}</Text>;
}
export function TileIcon({ icon: Icon, size = 28 }: { icon: AnyIcon; size?: number }) {
  const ink = useTileInk();
  return <Icon size={size} color={ink} strokeWidth={2.2} />;
}

type PressableScaleProps = {
  children: React.ReactNode; onPress?: () => void; disabled?: boolean; style?: StyleProp<ViewStyle>;
  haptic?: boolean; accessibilityLabel?: string; accessibilityRole?: AccessibilityRole; accessibilityHint?: string;
  accessibilityState?: { selected?: boolean; disabled?: boolean; checked?: boolean; busy?: boolean };
  /** Style for the outer Pressable (e.g. flex: 1 inside a row). */
  containerStyle?: StyleProp<ViewStyle>;
};

/** Squishy press: springs to 0.96, overshoots slightly on release (opacity fallback under reduced motion). */
export function PressableScale({ children, onPress, disabled, style, haptic, accessibilityLabel, accessibilityRole = 'button', accessibilityHint, accessibilityState, containerStyle }: PressableScaleProps) {
  const reduce = useReducedMotion();
  const { c } = useTheme();
  const [focused, setFocused] = useState(false);
  const p = useSharedValue(0);
  const anim = useAnimatedStyle(() => reduce
    ? { opacity: 1 - 0.3 * p.value }
    : { transform: [{ scale: 1 - 0.04 * p.value }] });
  // R15-57: Android drew its default focus highlight as a grey SQUARE over the outer Pressable (round buttons, pills).
  // A transparent ripple takes over the focused state (so no system box), and our own ring follows the inner shape:
  // on this view when its style is rounded, else on the first Card/StickerTile inside, else here with the usual
  // 22 dp row radius (most custom rows are rounded Views).
  const ownShape = StyleSheet.flatten(style)?.borderRadius != null;
  const claimed = useRef(false);
  const ctx = useMemo<FocusRingCtx>(() => ({ focused, claim: () => { claimed.current = true; } }), [focused]);
  const ringHere = focused && (ownShape || !claimed.current);
  return (
    <Pressable
      accessibilityRole={accessibilityRole} accessibilityLabel={accessibilityLabel} accessibilityHint={accessibilityHint}
      accessibilityState={{ ...accessibilityState, disabled: !!disabled }}
      disabled={disabled} onPress={onPress} style={containerStyle}
      android_ripple={{ color: 'transparent' }}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      onPressIn={() => { if (haptic) haptics.press(); p.value = reduce ? withTiming(1, { duration: 90 }) : withSpring(1, springs.snappy); }}
      onPressOut={() => { p.value = reduce ? withTiming(0, { duration: 120 }) : withSpring(0, springs.squish); }}>
      <Animated.View style={[style, ringHere ? (ownShape ? focusRingStyle(c.link) : { ...focusRingStyle(c.link), borderRadius: 22 }) : null, anim]}>
        {ownShape ? children : <FocusRingContext.Provider value={ctx}>{children}</FocusRingContext.Provider>}
      </Animated.View>
    </Pressable>
  );
}

/** Pill button. primary = rose with a small hard sticker shadow; ghost = soft outline. */
export function Button({ title, onPress, variant = 'primary', disabled, busy }: { title: string; onPress: () => void; variant?: 'primary' | 'ghost'; disabled?: boolean; busy?: boolean }) {
  const { c, mode } = useTheme();
  const primary = variant === 'primary';
  const face = (
    <PressableScale accessibilityLabel={title} onPress={onPress} disabled={disabled} accessibilityState={{ busy: !!busy }} haptic
      style={{ minHeight: 52, paddingVertical: spacing.sm, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.xl,
        backgroundColor: primary ? c.primary : c.surface, borderWidth: primary ? 0 : 2, borderColor: c.edgeButton, opacity: disabled && !primary ? 0.5 : 1 }}>{/* R15-34: primary fades once, on the HardShadow wrapper (was 0.5 x 0.5) */}
      <Text maxFontSizeMultiplier={CONTROL_MAX_SCALE} style={[t.label, { color: primary ? c.onPrimary : c.link, fontSize: 16, textAlign: 'center', alignSelf: 'stretch' }]}>{title}</Text>{/* R15-39: stretch, so Android never measures the label a hair short and clips its last word */}
    </PressableScale>
  );
  if (!primary) return <View style={{ marginVertical: spacing.xs }}>{face}</View>;
  return <HardShadow color={mode === 'light' ? 'rgba(169,58,92,0.25)' : 'rgba(0,0,0,0.4)'} radius={radii.pill} style={{ marginVertical: spacing.xs, opacity: disabled ? 0.5 : 1 }}>{face}</HardShadow>;
}

/** Round 44px icon button (white, soft shadow). */
export function IconButton({ icon: Icon, label, onPress, size = 20, role = 'button' }: { icon: AnyIcon; label: string; onPress: () => void; size?: number; role?: AccessibilityRole }) {
  const { c } = useTheme();
  return (
    <PressableScale onPress={onPress} accessibilityLabel={label} accessibilityRole={role}
      style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c.surface, borderWidth: 1.5, borderColor: c.border, alignItems: 'center', justifyContent: 'center' }}>
      <Icon size={size} color={c.text} strokeWidth={2.2} />
    </PressableScale>
  );
}

const TINT = { blush: 'blushTint', butter: 'butterTint', lavender: 'lavenderTint', sky: 'skyTint', mint: 'mintTint' } as const;
const INK = { blush: 'onBlush', butter: 'onButter', lavender: 'onLavender', sky: 'onSky', mint: 'onMint' } as const;

/** Pill chip. `tint` picks the pastel family; omit for a plain surface chip. */
export function Chip({ label, tint, icon: Icon, onPress, selected, style }: { label: string; tint?: Pastel; icon?: AnyIcon; onPress?: () => void; selected?: boolean; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  const bg = tint ? c[TINT[tint]] : c.surface;
  const ink = tint ? c[INK[tint]] : c.text;
  const inner = (
    <View style={[{ minHeight: 36, paddingHorizontal: 14, borderRadius: radii.chip, backgroundColor: bg, flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: selected ? 2 : 0, borderColor: c.primary }, style]}>
      {Icon ? <Icon size={14} color={ink} strokeWidth={2.4} /> : null}
      <Text maxFontSizeMultiplier={CONTROL_MAX_SCALE} style={{ fontFamily: fonts.bold, fontSize: 14, color: ink }}>{label}</Text>
    </View>
  );
  if (!onPress) return inner;
  return <PressableScale onPress={onPress} accessibilityLabel={label} accessibilityState={{ selected: !!selected }} style={{ minHeight: 44, justifyContent: 'center' }}>{inner}</PressableScale>;
}

/** Sticker shortcut tile: icon over label on a pastel fill. `wide` lays icon + label (+ caption) in a short full-width row. */
export function ShortcutTile({ icon: Icon, label, onPress, pastel = 'butter', wide, caption, tilt }: { icon: AnyIcon; label: string; onPress: () => void; pastel?: Pastel; wide?: boolean; caption?: string; tilt?: number }) {
  return (
    <PressableScale onPress={onPress} haptic accessibilityLabel={label} accessibilityRole="link" containerStyle={{ flex: wide ? undefined : 1, width: wide ? '100%' : undefined, transform: tilt ? [{ rotate: `${tilt}deg` }] : undefined }}>
      {wide ? (
        <StickerTile pastel={pastel} style={{ minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }}>
          <TileIcon icon={Icon} />
          <View style={{ flex: 1 }}>
            <TileText style={{ fontFamily: fonts.bold, fontSize: 16 }}>{label}</TileText>
            {caption ? <TileText style={{ fontFamily: fonts.medium, fontSize: 13 }}>{caption}</TileText> : null}
          </View>
        </StickerTile>
      ) : (
        <StickerTile pastel={pastel} style={{ minHeight: 84, alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: spacing.sm, paddingVertical: spacing.md }}>
          <TileIcon icon={Icon} />
          <TileText style={{ fontFamily: fonts.bold, fontSize: 14 }}>{label}</TileText>
        </StickerTile>
      )}
    </PressableScale>
  );
}

/** Placeholder shimmer block; static under reduced motion. */
export function Skeleton({ height = 16, width = '100%', style }: { height?: number; width?: number | `${number}%`; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  const reduce = useReducedMotion();
  const o = useSharedValue(0.55);
  useEffect(() => {
    if (reduce) { o.value = 0.7; return; }
    o.value = withRepeat(withSequence(withTiming(1, { duration: 900 }), withTiming(0.55, { duration: 900 })), -1);
  }, [reduce, o]);
  const anim = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[{ height, width, borderRadius: radii.sm, backgroundColor: c.surfaceAlt }, anim, style]} />;
}

/** Skeleton stand-in for a list or screen while loading. */
export function LoadingSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <View accessibilityRole="progressbar" accessibilityLabel="Loading" style={{ gap: spacing.md }}>
      {Array.from({ length: rows }, (_, i) => (
        <Card key={i} quiet><Skeleton height={18} width="60%" /><Skeleton height={14} style={{ marginTop: spacing.sm }} /></Card>
      ))}
    </View>
  );
}

export function EmptyState({ icon: Icon, text, actionLabel, onAction }: { icon: AnyIcon; text: string; actionLabel?: string; onAction?: () => void }) {
  const { c } = useTheme();
  return (
    <View style={{ alignItems: 'center', paddingVertical: spacing.xxl, paddingHorizontal: spacing.lg, gap: spacing.md }}>
      <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: c.glow, alignItems: 'center', justifyContent: 'center' }}>
        <Icon size={32} color={c.link} strokeWidth={1.75} />
      </View>
      <Body muted style={{ textAlign: 'center' }}>{text}</Body>
      {actionLabel && onAction ? <Button title={actionLabel} variant="ghost" onPress={onAction} /> : null}
    </View>
  );
}

/** Staggered fade-up entrance (40 ms per item, max 6); plain render under reduced motion. */
export function Reveal({ index = 0, children }: { index?: number; children: React.ReactNode }) {
  const reduce = useReducedMotion();
  if (reduce) return <View>{children}</View>;
  return <Animated.View entering={FadeInDown.delay(Math.min(index, 6) * 40).duration(260)}>{children}</Animated.View>;
}
