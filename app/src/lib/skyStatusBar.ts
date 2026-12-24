// R18-10: tabletop draws the partner's sky under the status bar. The light app theme uses dark icons, which vanish on a
// dark sky ("dark" = the SkyHeader rule, SKY_TINT[..].night). null = no override, the app-wide style applies.
export function skyStatusBarStyle(nightSky: boolean, mode: string, focused: boolean): 'light' | null {
  return focused && nightSky && mode === 'light' ? 'light' : null;
}
