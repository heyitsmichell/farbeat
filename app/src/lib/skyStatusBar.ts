// R18-10: tabletop draws the partner's sky under the status bar, so the icons follow the sky, not the theme.
// "night" = SKY_TINT[..].night; every other sky starts light enough (dusk too) for dark icons.
// null = no override, the app-wide style already suits.
export function skyStatusBarStyle(nightSky: boolean, mode: string, focused: boolean): 'light' | 'dark' | null {
  const want = nightSky ? 'light' : 'dark';
  const themed = mode === 'light' ? 'dark' : 'light';
  return focused && want !== themed ? want : null;
}
