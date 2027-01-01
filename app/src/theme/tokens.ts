// "Mochi in the Sky" design tokens (doc 02 §2.1). Colors live in palette.json so
// scripts/check-contrast.mjs and the app share one source of truth.
import palette from './palette.json';

export type ThemeMode = 'light' | 'dark' | 'oled';
export type Vibe = 'missing_you' | 'busy' | 'need_a_hug' | 'ready_to_call' | 'sleeping';

export type Colors = (typeof palette)['light'];

export const colors: Record<ThemeMode, Colors> = {
  light: palette.light,
  dark: palette.dark,
  oled: palette.midnight,
};

/** Bedtime look: the Dusk palette with a dimmer lamp-gold primary. Applied by useTheme during my sleep window. */
export const bedtimeColors: Colors = palette.bedtime;

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 } as const;
export const radii = {
  sm: 12, md: 20, lg: 28, xl: 32, pill: 999,
  // by role: one thing leads (hero), the rest step down.
  hero: 32, card: 24, sticker: 20, chip: 14, input: 14,
} as const;

export const typography = {
  sizes: { caption: 12, small: 14, body: 16, title: 20, h2: 24, h1: 32, display: 40 },
  lineHeightRatio: { tight: 1.3, normal: 1.4, loose: 1.5 },
} as const;

export const VIBES: Vibe[] = ['missing_you', 'busy', 'need_a_hug', 'ready_to_call', 'sleeping'];

export const vibeLabels: Record<Vibe, string> = {
  missing_you: 'Missing you',
  busy: 'A bit busy',
  need_a_hug: 'Need a hug',
  ready_to_call: 'Ready to call',
  sleeping: 'Out like a light',
};

/** Verb phrase for "<name> <phrase>" sentences (e.g. "Mika needs a hug"). */
export const vibePhrases: Record<Vibe, string> = {
  missing_you: 'is missing you',
  busy: 'is a bit busy',
  need_a_hug: 'needs a hug',
  ready_to_call: 'is ready to call',
  sleeping: 'is out like a light',
};

export type Mood = 'happy' | 'missing' | 'busy' | 'hug' | 'call' | 'sleeping';
/** A Mochi that stands for a person and shows no vibe. The only place these are written down. */
export const MOCHI_ME: string = '#FFE7A8';
export const MOCHI_THEM: string = '#FBC9D5';

/** The six colours a person may pick for their Mochi (CONTRACT-mochi-colours-2026-12-30). Saved on the server as the key.
 * Lavender is never a person colour: purple means nobody. */
export type MochiColourKey = 'butter' | 'blush' | 'sky' | 'mint' | 'peach' | 'cloud';
export const MOCHI_COLOUR_ORDER: MochiColourKey[] = ['butter', 'blush', 'sky', 'mint', 'peach', 'cloud'];
export const MOCHI_COLOURS: Record<MochiColourKey, string> = {
  butter: '#FFE7A8', blush: '#FBC9D5', sky: '#CFE6FF', mint: '#CDEBDB', peach: '#FFD3B8', cloud: '#FBF8F4',
};
export function isMochiColourKey(v: unknown): v is MochiColourKey {
  return typeof v === 'string' && (MOCHI_COLOUR_ORDER as string[]).includes(v);
}

/** Who looks which colour on this phone. Not picked = the old rule (me yellow, them pink), but an unpicked person never takes
 * the colour the other one picked, so the two only match when both chose it. Unknown keys count as not picked. */
export function resolveMochiColours(mine: unknown, theirs: unknown): { me: string; them: string } {
  const m = isMochiColourKey(mine) ? mine : null;
  const t = isMochiColourKey(theirs) ? theirs : null;
  if (m && t) return { me: MOCHI_COLOURS[m], them: MOCHI_COLOURS[t] };
  if (m) return { me: MOCHI_COLOURS[m], them: m === 'blush' ? MOCHI_ME : MOCHI_THEM };
  if (t) return { me: t === 'butter' ? MOCHI_THEM : MOCHI_ME, them: MOCHI_COLOURS[t] };
  return { me: MOCHI_ME, them: MOCHI_THEM };
}

/** One thing a Mochi can wear (CONTRACT-mochi-accessories-2027-01-01). Saved on the server as the key; null = nothing. */
export type MochiWearKey = 'scarf' | 'bow' | 'flower' | 'luggage_tag';
export const MOCHI_WEAR_ORDER: MochiWearKey[] = ['scarf', 'bow', 'flower', 'luggage_tag'];
/** The scarf is free; the rest are part of Farbeat Pro (the server checks it too, 0074). */
export const MOCHI_WEAR_PRO: Record<MochiWearKey, boolean> = { scarf: false, bow: true, flower: true, luggage_tag: true };
/** Under this size an item is only a speck, so Mochi doesn't draw it. */
export const MOCHI_WEAR_MIN_SIZE = 40;
/** What a Mochi wears, ready to draw. `scarf` is the other person's own colour, never a vibe colour. */
export type MochiWear = { item: MochiWearKey; scarf: string };
export function isMochiWearKey(v: unknown): v is MochiWearKey {
  return typeof v === 'string' && (MOCHI_WEAR_ORDER as string[]).includes(v);
}
/** What each of us wears on this phone: my scarf takes their colour, theirs takes mine. Unknown keys (a newer app) count as nothing. */
export function resolveMochiWear(mine: unknown, theirs: unknown, colours: { me: string; them: string }): { meWear: MochiWear | null; themWear: MochiWear | null } {
  return {
    meWear: isMochiWearKey(mine) ? { item: mine, scarf: colours.them } : null,
    themWear: isMochiWearKey(theirs) ? { item: theirs, scarf: colours.me } : null,
  };
}

type PastelKey = 'blush' | 'sky' | 'lavender' | 'butter' | 'mint';

/** The single place vibe -> mochi mood + pastel mapping lives. Mochi body hexes are fixed (not themed). */
export const VIBE_META: Record<Vibe, { mood: Mood; body: string; pastel: PastelKey; ink: 'onBlush' | 'onSky' | 'onLavender' | 'onButter' | 'onMint'; tint: 'blushTint' | 'skyTint' | 'lavenderTint' | 'butterTint' | 'mintTint' }> = {
  missing_you: { mood: 'missing', body: '#FBC9D5', pastel: 'blush', ink: 'onBlush', tint: 'blushTint' },
  busy: { mood: 'busy', body: '#CFE6FF', pastel: 'sky', ink: 'onSky', tint: 'skyTint' },
  need_a_hug: { mood: 'hug', body: '#DCCBFF', pastel: 'lavender', ink: 'onLavender', tint: 'lavenderTint' },
  ready_to_call: { mood: 'call', body: '#FFE7A8', pastel: 'butter', ink: 'onButter', tint: 'butterTint' },
  sleeping: { mood: 'sleeping', body: '#CDEBDB', pastel: 'mint', ink: 'onMint', tint: 'mintTint' },
};

/** Readable ink colour for a vibe (text on surface/bg/its tint). */
export function vibeColor(vibe: Vibe, mode: ThemeMode): string {
  return colors[mode][VIBE_META[vibe].ink];
}

export const motion = { spring: { damping: 18, stiffness: 180 }, revealMs: 600 } as const;

export const fonts = {
  /** Display / feelings: screen titles, headlines. */
  display: 'Fraunces_600SemiBold_Italic',
  /** Big numbers (countdown). */
  number: 'Fraunces_600SemiBold',
  /** Partner's handwritten words. */
  hand: 'Caveat_600SemiBold',
  body: 'Nunito_500Medium',
  medium: 'Nunito_600SemiBold',
  semibold: 'Nunito_700Bold',
  bold: 'Nunito_800ExtraBold',
} as const;

/** Type scale. Use these instead of ad-hoc fontSize values. */
export const type = {
  display: { fontFamily: fonts.display, fontSize: 40, lineHeight: 48, letterSpacing: -0.5 },
  h1: { fontFamily: fonts.display, fontSize: 30, lineHeight: 36, letterSpacing: -0.2 },
  number: { fontFamily: fonts.number, fontSize: 38, lineHeight: 42, letterSpacing: 0 },
  hand: { fontFamily: fonts.hand, fontSize: 24, lineHeight: 29, letterSpacing: 0 },
  title: { fontFamily: fonts.bold, fontSize: 18, lineHeight: 26, letterSpacing: 0 },
  body: { fontFamily: fonts.medium, fontSize: 16, lineHeight: 24, letterSpacing: 0 },
  caption: { fontFamily: fonts.semibold, fontSize: 13, lineHeight: 18, letterSpacing: 0.1 },
  label: { fontFamily: fonts.bold, fontSize: 15, lineHeight: 20, letterSpacing: 0.1 },
} as const;

export const springs = {
  snappy: { damping: 18, stiffness: 240, mass: 0.8 },
  soft: { damping: 16, stiffness: 120, mass: 1 },
  bouncy: { damping: 10, stiffness: 180 },
  /** Squishy press: slight overshoot on release. */
  squish: { damping: 9, stiffness: 260, mass: 0.7 },
} as const;

/** Warm paper-card look (gift note, mission cards). Fixed, not themed: it is a paper object in every mode. */
export const paperCard = { paper: '#FFFDF8', ink: '#3B2A2F', accent: '#A63759', muted: '#6E5A60' } as const;
