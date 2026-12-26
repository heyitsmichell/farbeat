// iOS widget layout (SwiftUI via @expo/ui/swift-ui). Runs in the isolated widget runtime:
// no hooks, no async, no outer-scope consts inside the function body (all constants are local).
// NOTE (pending, QA-B14): still to confirm on device: whether top-level `import` of @expo/ui components in this file is bundled into the widget
// runtime as expected; per expo-widgets typings only the 'widget' directive + createWidget are documented.
import { Text, VStack, HStack, Spacer, Image } from '@expo/ui/swift-ui';
import { font, foregroundStyle, containerBackground, padding, widgetURL, lineLimit, minimumScaleFactor } from '@expo/ui/swift-ui/modifiers';
import type { WidgetEnvironment } from 'expo-widgets';
import type { CoupleWidgetProps } from './CoupleWidget';

export function CoupleWidgetLayout(props: CoupleWidgetProps, env: WidgetEnvironment) {
  'widget';
  // R18-05 (Figma 154:147): after Sign out, no partner data at all. No widgetURL: a tap opens the app, the gate shows Welcome back.
  if (props.signedOut) {
    const soDark = env.colorScheme === 'dark';
    if ((env.widgetFamily ?? 'systemSmall') === 'accessoryRectangular') {
      return (
        <VStack alignment="leading" modifiers={[containerBackground('#00000000', 'widget')]}>
          <Text modifiers={[font({ family: 'Fraunces-SemiBold', size: 14 }), lineLimit(1)]}>Farbeat</Text>
          <Text modifiers={[font({ family: 'Nunito-Regular', size: 12 })]}>Signed out</Text>
          <Text modifiers={[font({ family: 'Nunito-Regular', size: 12 })]}>Tap to sign in</Text>
        </VStack>
      );
    }
    return (
      <VStack alignment="leading" spacing={4} modifiers={[padding({ all: 12 }), containerBackground(soDark ? '#1F1A2E' : '#FAF5F2', 'widget')]}>
        <Text modifiers={[font({ family: 'Fraunces-SemiBold', size: 20 }), foregroundStyle(soDark ? '#FF8A7A' : '#B3423A'), lineLimit(1), minimumScaleFactor(0.7)]}>Signed out</Text>
        <Spacer />
        <HStack>
          <Text modifiers={[font({ family: 'Nunito-Bold', size: 14 }), foregroundStyle(soDark ? '#F4ECE8' : '#2A1F24'), lineLimit(1)]}>Tap to sign in</Text>
          <Spacer />
        </HStack>
      </VStack>
    );
  }
  // Partner's sky (F3): when a phase is supplied the background follows the partner's sky. The final
  // illustrations (assets/delight/sky) are TBD; a phase tint stands in until art ships via widgetsDirectory.
  // widgetTheme: 'sky' follows the partner's sky, 'system' follows the phone, 'light' is always the light card.
  const theme = props.widgetTheme ?? 'sky';
  const phase = theme === 'sky' ? props.skyPhase : undefined;
  const skyDark = phase === 'night' || phase === 'dusk' || phase === 'dawn';
  const dark = phase ? skyDark : theme === 'light' ? false : env.colorScheme === 'dark';
  // Sky gradient per phase (Figma 6 · Widgets). containerBackground takes a ShapeStyle, not an image, so the
  // sky art ships as gradients; the PNGs in WidgetAssets.xcassets are placeholders for later.
  const skyTop = phase === 'night' ? '#0F0E22' : phase === 'dusk' ? '#2E2140' : phase === 'dawn' ? '#3E2F55' : '#CFE3F2';
  const skyBottom = phase === 'night' ? '#2A2346' : phase === 'dusk' ? '#6A3B5A' : phase === 'dawn' ? '#8E5A6E' : '#F7E6EC';
  const bg = phase
    ? { type: 'linearGradient' as const, colors: [skyTop, skyBottom], startPoint: { x: 0.5, y: 0 }, endPoint: { x: 0.5, y: 1 } }
    : dark ? '#17131A' : '#FBF6F1';
  const text = dark ? '#F4ECE8' : '#2A1F24';
  const muted = dark ? '#B9AAB0' : '#4F4046';
  const accent = dark ? '#FF8A7A' : '#B3423A';
  // QA-P2-276 (Figma 82:268): nobody paired, so no time line and no partner, only the invitation on up to two lines.
  if (props.unpaired) {
    if ((env.widgetFamily ?? 'systemSmall') === 'accessoryRectangular') {
      return (
        <VStack alignment="leading" modifiers={[containerBackground('#00000000', 'widget'), widgetURL('farbeat://home')]}>
          <Text modifiers={[font({ family: 'Fraunces-SemiBold', size: 14 }), lineLimit(2)]}>{props.vibeLabel}</Text>
        </VStack>
      );
    }
    return (
      <VStack alignment="leading" modifiers={[padding({ all: 12 }), containerBackground(bg, 'widget'), widgetURL('farbeat://vibe')]}>
        <HStack>
          <Text modifiers={[font({ family: 'Fraunces-SemiBold', size: env.widgetFamily === 'systemMedium' ? 24 : 20 }), foregroundStyle(accent), lineLimit(2), minimumScaleFactor(0.7)]}>{props.vibeLabel}</Text>
          <Spacer />
        </HStack>
        <Spacer />
      </VStack>
    );
  }
  // Paper plane track (F7): 21 positions; dotted line as text, plane as an SF Symbol.
  const step = Math.max(0, Math.min(20, props.planeStep ?? 0));
  const hasTrack = props.planeStep != null;
  const dotsBefore = '·'.repeat(Math.round(step / 2));
  const dotsAfter = '·'.repeat(10 - Math.round(step / 2));
  const heartColor = dark ? '#F28CA6' : '#C2456A';
  const fromText = props.todayTaps ? `${props.todayTaps} from ${props.partnerName}` : '';
  const family = env.widgetFamily ?? 'systemSmall';
  const countdown =
    props.countdownDays == null ? '' : props.countdownDays === 0 ? 'Today!' : `${props.countdownDays} days`;
  const sub = [countdown, props.reunionTitle].filter(Boolean).join(' · ');

  if (family === 'accessoryRectangular') {
    // Lock screen: vibrant mode, keep to plain text.
    return (
      <VStack alignment="leading" modifiers={[containerBackground('#00000000', 'widget'), widgetURL('farbeat://home')]}>
        <Text modifiers={[font({ family: 'Fraunces-SemiBold', size: 14 }), lineLimit(1)]}>
          {`${props.partnerName}: ${props.vibeLabel}`}
        </Text>
        <Text modifiers={[font({ family: 'Nunito-Regular', size: 12 })]}>{`${props.partnerTime}${props.isSleeping ? ' (asleep)' : ''}`}</Text>
        <HStack spacing={4}>
          <Text modifiers={[font({ family: 'Nunito-Regular', size: 12 }), lineLimit(1)]}>{sub}</Text>
          {fromText ? <Image systemName="heart.fill" size={11} /> : null}
          {fromText ? <Text modifiers={[font({ family: 'Nunito-Regular', size: 12 }), lineLimit(1), minimumScaleFactor(0.7)]}>{fromText}</Text> : null}
        </HStack>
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
        <Text modifiers={[font({ family: 'Nunito-Bold', size: 12 }), foregroundStyle(muted)]}>{props.partnerName}</Text>
        <Spacer />
        <Text modifiers={[font({ family: 'Nunito-Bold', size: 12 }), foregroundStyle(muted), ...(medium ? [] : [lineLimit(1), minimumScaleFactor(0.7)])]}>
          {/* Small: drop "about " so the time fits beside the name (R4-iOS-01, was "about 4:1…"). R15-45: and shrink rather than cut. */}
          {`${!medium && props.partnerTime.startsWith('about ') ? props.partnerTime.slice(6) : props.partnerTime}${props.isSleeping ? (medium ? ' (asleep)' : ' · asleep') : ''}`}
        </Text>
      </HStack>
      {/* R15-45: the small widget has ~109 pt of width (system content margins + our 12 pt), so 'No vibe yet' was cut; shrink to fit (small only: in medium SwiftUI shrank it to save height). */}
      <Text modifiers={[font({ family: 'Fraunces-SemiBold', size: medium ? 24 : 20 }), foregroundStyle(accent), ...(medium ? [] : [lineLimit(1), minimumScaleFactor(0.7)])]}>
        {props.vibeLabel}
      </Text>
      {medium && props.note ? (
        <Text modifiers={[font({ family: 'Nunito-Regular', size: 14 }), foregroundStyle(text), lineLimit(2)]}>{props.note}</Text>
      ) : null}
      <Spacer />
      {hasTrack ? (
        <HStack spacing={0}>
          <Text modifiers={[font({ family: 'Nunito-Regular', size: 11 }), foregroundStyle(muted), lineLimit(1)]}>{dotsBefore}</Text>
          <Image systemName="airplane" size={12} color={muted} />
          <Text modifiers={[font({ family: 'Nunito-Regular', size: 11 }), foregroundStyle(muted), lineLimit(1)]}>{dotsAfter}</Text>
        </HStack>
      ) : null}
      <HStack spacing={4}>
        <Text modifiers={[font({ family: 'Nunito-Bold', size: 14 }), foregroundStyle(text), lineLimit(1)]}>{sub}</Text>
        {medium && fromText ? <Image systemName="heart.fill" size={12} color={heartColor} /> : null}
        {medium && fromText ? <Text modifiers={[font({ family: 'Nunito-Bold', size: 14 }), foregroundStyle(text), lineLimit(1), minimumScaleFactor(0.8)]}>{fromText}</Text> : null}
      </HStack>
      {!medium && fromText ? (
        <HStack spacing={3}>
          <Image systemName="heart.fill" size={11} color={heartColor} />
          <Text modifiers={[font({ family: 'Nunito-Bold', size: 12 }), foregroundStyle(text), lineLimit(1), minimumScaleFactor(0.7)]}>{fromText}</Text>
        </HStack>
      ) : null}
      {props.skyCaption && medium ? <Text modifiers={[font({ family: 'Nunito-Regular', size: 11 }), foregroundStyle(muted), lineLimit(1)]}>{props.skyCaption}</Text> : null}
      {props.stale ? (
        <Text modifiers={[font({ family: 'Nunito-Regular', size: 10 }), foregroundStyle(muted)]}>Updated a while ago</Text>
      ) : null}
    </VStack>
  );
}
