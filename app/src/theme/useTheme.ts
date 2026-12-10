import { useContext } from 'react';
import { useColorScheme } from 'react-native';
import { bedtimeColors, colors, type ThemeMode } from './tokens';
import { useBedtimeActive } from './bedtimeStore';
import { useCalmPref, useLookPref } from './appearanceStore';
import { resolveLook, type Look } from './look';
import { ThemeFreezeContext, pickOverride, useHeldTheme } from './themeHold';

/** Colour jobs: aliases named by what they do (the raw names stay valid). Fill* = pastel as a solid fill in every look (Midnight tiles are outlines, so their pastel keys are black). */
function withRoles(base: (typeof colors)[ThemeMode], midnight: boolean) {
  const f = (solid: string, ink: string) => (midnight ? ink : solid);
  return {
    ...base, reunionAccent: base.highlight, feltGood: base.success, ctaFill: base.primary, inkLine: base.text, quietBorder: base.border,
    fillBlush: f(base.blush, base.tileInkBlush), fillSky: f(base.sky, base.tileInkSky), fillButter: f(base.butter, base.tileInkButter),
    fillLavender: f(base.lavender, base.tileInkLavender), fillMint: f(base.mint, base.tileInkMint),
  };
}

/**
 * Look = appearance preference x OS scheme x bedtime (see look.ts). `mode` is 'dark' for Dusk, 'oled' for Midnight, 'light' otherwise.
 * `bedtime` tells components to hold still: during my sleep window, or in a dark look when "Calmer at night" is on.
 * An explicit `override` mode (rare) forces that palette.
 */
export function useTheme(explicit?: ThemeMode) {
  const held = useHeldTheme(); // R15-56: auth screens keep their look until the gate leaves them
  const frozen = useContext(ThemeFreezeContext); // R15-56 (iOS): a screen leaving with a slide keeps its look
  const override = pickOverride(explicit, frozen, held);
  const scheme = useColorScheme();
  const bedtimeNow = useBedtimeActive();
  const pref = useLookPref();
  const calm = useCalmPref();
  const look: Look = override ? (override === 'oled' ? 'midnight' : override === 'dark' ? 'dusk' : 'light') : resolveLook(pref, scheme, bedtimeNow);
  const mode: ThemeMode = look === 'midnight' ? 'oled' : look === 'dusk' ? 'dark' : 'light';
  // Dusk reached only through the bedtime swap keeps its dimmer lamp-gold; a chosen Dusk uses the normal one.
  const swap = !override && look === 'dusk' && bedtimeNow && pref !== 'dusk' && scheme !== 'dark';
  const bedtime = bedtimeNow || (look !== 'light' && calm);
  return { mode, look, bedtime, c: withRoles(swap ? bedtimeColors : colors[mode], look === 'midnight') };
}
