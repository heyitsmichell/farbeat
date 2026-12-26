// Android widget layout (Jetpack Compose subset via @expo/ui). Runs in the isolated widget runtime:
// no hooks, no async, no outer-scope values inside the function body.
// Clock shown at minute precision, prefixed "~" because Android has no timeline (doc 02 §2.2).
// Simple top-down stack: this widget runtime ignores weight/arrangement (a weighted Spacer pushed the last line
// out of the box), so nothing relies on them. Sized for the 2x2 default (about 150x150dp): every line has maxLines so text can never spill out of the box.
// No emoji (design rule): hearts are words, not glyphs that Android renders as colour emoji.
import { Box, Column, Text } from '@expo/ui/jetpack-compose';
import { paddingAll, background, fillMaxSize } from '@expo/ui/jetpack-compose/modifiers';
import type { WidgetEnvironment } from 'expo-widgets';
import type { CoupleWidgetProps } from './CoupleWidget';

export function CoupleWidgetLayout(props: CoupleWidgetProps, env: WidgetEnvironment) {
  'widget';
  // R18-05 (Figma 154:147): after Sign out, no partner data at all. Tap opens the app (gate shows Welcome back).
  if (props.signedOut) {
    const so = props.systemDark ?? env.colorScheme === 'dark';
    return (
      <Box modifiers={[fillMaxSize(), background(so ? '#1F1A2E' : '#FAF5F2'), paddingAll(18)]}>
        <Column modifiers={[fillMaxSize()]}>
          <Text color={so ? '#FF8A7A' : '#B3423A'} maxLines={1} style={{ fontSize: 24, fontWeight: '700', lineHeight: 28, fontFamily: 'serif' }}>Signed out</Text>
          <Text style={{ fontSize: 20 }}>{' '}</Text>
          <Text style={{ fontSize: 20 }}>{' '}</Text>
          <Text color={so ? '#F4ECE8' : '#2A1F24'} maxLines={1} style={{ fontSize: 16, fontWeight: '700' }}>Tap to sign in</Text>
        </Column>
      </Box>
    );
  }
  const theme = props.widgetTheme ?? 'sky';
  const phase = theme === 'sky' ? props.skyPhase : undefined;
  const skyDark = phase === 'night' || phase === 'dusk' || phase === 'dawn';
  const phoneDark = props.systemDark ?? env.colorScheme === 'dark';
  const dark = phase ? skyDark : theme === 'light' ? false : phoneDark;
  // R15-29: golden hour matches the Today sky card (SKY_TINT.golden), light peach with dark text.
  const skyBg = phase === 'night' ? '#141226' : phase === 'dusk' ? '#3A2742' : phase === 'dawn' ? '#4A3550' : props.golden ? '#F9D3B6' : '#CFE3F2';
  const bg = phase ? skyBg : dark ? '#17131A' : '#FBF6F1';
  const text = dark ? '#F4ECE8' : '#2A1F24';
  const muted = dark ? '#C9BCC1' : '#4F4046';
  const accent = dark ? '#FF9A8C' : '#A63759';
  // QA-P2-276 (Figma 82:268): nobody paired, so no time line and no partner, only the invitation on up to two lines.
  if (props.unpaired) {
    return (
      <Box modifiers={[fillMaxSize(), background(bg), paddingAll(18)]}>
        <Column modifiers={[fillMaxSize()]}>
          <Text color={accent} maxLines={2} overflow="ellipsis" style={{ fontSize: 24, fontWeight: '700', lineHeight: 28, fontFamily: 'serif' }}>
            {props.vibeLabel}
          </Text>
        </Column>
      </Box>
    );
  }
  const countdown =
    props.countdownDays == null ? '' : props.countdownDays === 0 ? 'Landing today' : props.countdownDays === 1 ? '1 day to go' : `${props.countdownDays} days to go`;
  // Short so it fits the 2x2 card (R5-AND-01: 'N hearts from Sam today' was cut to 'N hearts from …').
  const hearts = props.todayTaps ? `♥ ${props.todayTaps} from ${props.partnerName}` : '';
  // R15-28: with no visit, title or hearts, show where they are and how far ahead, so the lower half is never empty.
  const filler = !countdown && !props.reunionTitle && !hearts;
  const bottom = countdown || props.reunionTitle || hearts || (props.isSleeping ? 'Asleep now' : props.partnerTzLabel || '');
  const bottomSub = countdown ? hearts : filler ? (props.offsetLabel ?? '') : '';
  // Box contentAlignment is ignored by this runtime (verified on device: bottom Box stays at top), so balance with a spacer line.
  return (
    <Box modifiers={[fillMaxSize(), background(bg), paddingAll(18)]}>
      <Column modifiers={[fillMaxSize()]}>
        {/* Name, day part first ("Afternoon for Mika") so it never truncates (QA-O05 / QA-O43). */}
        <Text color={muted} maxLines={1} overflow="ellipsis" style={{ fontSize: 14, fontWeight: '400' }}>
          {`${props.partnerTime.charAt(0).toUpperCase()}${props.partnerTime.slice(1)} for ${props.partnerName}`}
        </Text>
        <Text color={accent} maxLines={2} overflow="ellipsis" style={{ fontSize: 24, fontWeight: '700', lineHeight: 28, fontFamily: 'serif' }}>
          {props.vibeLabel}
        </Text>
        <Text style={{ fontSize: 20 }}>{' '}</Text>
        {bottom ? <Text color={text} maxLines={1} overflow="ellipsis" style={{ fontSize: 18, fontWeight: '700' }}>{bottom}</Text> : null}
        {bottomSub ? <Text color={muted} maxLines={1} overflow="ellipsis" style={{ fontSize: 13 }}>{bottomSub}</Text> : null}
      </Column>
    </Box>
  );
}
