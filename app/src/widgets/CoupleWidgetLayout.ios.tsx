// iOS widget layout (SwiftUI via @expo/ui/swift-ui). Runs in the isolated widget runtime:
// no hooks, no async, no outer-scope consts inside the function body (all constants are local).
// NOTE (pending, QA-B14): still to confirm on device: whether top-level `import` of @expo/ui components in this file is bundled into the widget
// runtime as expected; per expo-widgets typings only the 'widget' directive + createWidget are documented.
import { Text, VStack, HStack, Spacer } from '@expo/ui/swift-ui';
import { font, foregroundStyle, containerBackground, padding, widgetURL, lineLimit } from '@expo/ui/swift-ui/modifiers';
import type { WidgetEnvironment } from 'expo-widgets';
import type { WidgetProps } from '../lib/time';

export function CoupleWidgetLayout(props: WidgetProps, env: WidgetEnvironment) {
  'widget';
  // Partner's sky (F3): when a phase is supplied the background follows the partner's sky. The final
  // illustrations (assets/delight/sky) are TBD; a phase tint stands in until art ships via widgetsDirectory.
  const phase = props.skyPhase;
  const skyDark = phase === 'night' || phase === 'dusk' || phase === 'dawn';
  const dark = phase ? skyDark : env.colorScheme === 'dark';
  const skyBg = phase === 'night' ? '#141226' : phase === 'dusk' ? '#3A2742' : phase === 'dawn' ? '#4A3550' : '#CFE3F2';
  const bg = phase ? skyBg : dark ? '#17131A' : '#FBF6F1';
  const text = dark ? '#F4ECE8' : '#2A1F24';
  const muted = dark ? '#B9AAB0' : '#4F4046';
  const accent = dark ? '#FF8A7A' : '#B3423A';
  // Paper plane track (F7): 21 positions rendered as text so no image lookup is needed in the widget runtime.
  const step = Math.max(0, Math.min(20, props.planeStep ?? 0));
  const track = props.planeStep == null ? '' : '\u00B7'.repeat(Math.round(step / 2)) + '\u2708' + '\u00B7'.repeat(10 - Math.round(step / 2));
  const taps = props.todayTaps ? `  \u2665 ${props.todayTaps}` : '';
  const family = env.widgetFamily ?? 'systemSmall';
  const countdown =
    props.countdownDays == null ? '' : props.countdownDays === 0 ? 'Today!' : `${props.countdownDays} days`;
  const sub = [countdown, props.reunionTitle].filter(Boolean).join(' · ');

  if (family === 'accessoryRectangular') {
    // Lock screen: vibrant mode, keep to plain text.
    return (
      <VStack alignment="leading" modifiers={[widgetURL('farbeat://home')]}>
        <Text modifiers={[font({ size: 14, weight: 'semibold' }), lineLimit(1)]}>
          {`${props.partnerName}: ${props.vibeLabel}`}
        </Text>
        <Text modifiers={[font({ size: 12 })]}>{`${props.partnerTime}${props.isSleeping ? ' (asleep)' : ''}`}</Text>
        <Text modifiers={[font({ size: 12 }), lineLimit(1)]}>{`${sub}${taps}`}</Text>
      </VStack>
    );
  }

  const medium = family === 'systemMedium';
  return (
    <VStack
      alignment="leading"
      spacing={4}
      modifiers={[padding({ all: 12 }), containerBackground(bg, 'widget'), widgetURL('farbeat://vibe')]}>
      <HStack>
        <Text modifiers={[font({ size: 12, weight: 'medium' }), foregroundStyle(muted)]}>{props.partnerName}</Text>
        <Spacer />
        <Text modifiers={[font({ size: 12, weight: 'medium' }), foregroundStyle(muted)]}>
          {`${props.partnerTime}${props.isSleeping ? ' (asleep)' : ''}`}
        </Text>
      </HStack>
      <Text modifiers={[font({ size: medium ? 24 : 20, weight: 'semibold', design: 'serif' }), foregroundStyle(accent)]}>
        {props.vibeLabel}
      </Text>
      {medium && props.note ? (
        <Text modifiers={[font({ size: 14 }), foregroundStyle(text), lineLimit(2)]}>{props.note}</Text>
      ) : null}
      <Spacer />
      {track ? <Text modifiers={[font({ size: 11 }), foregroundStyle(muted), lineLimit(1)]}>{track}</Text> : null}
      <Text modifiers={[font({ size: 14, weight: 'medium' }), foregroundStyle(text), lineLimit(1)]}>{`${sub}${taps}`}</Text>
      {props.skyCaption && medium ? <Text modifiers={[font({ size: 11 }), foregroundStyle(muted), lineLimit(1)]}>{props.skyCaption}</Text> : null}
      {props.stale ? (
        <Text modifiers={[font({ size: 10 }), foregroundStyle(muted)]}>Updated a while ago</Text>
      ) : null}
    </VStack>
  );
}
