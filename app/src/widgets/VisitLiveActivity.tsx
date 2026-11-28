// "Landing in 3h 20m" Live Activity (iOS only). Started via push-to-start at T-8h (ADR-011);
// url 'farbeat://visit' is documented for deep linking.
import { Text, VStack, HStack } from '@expo/ui/swift-ui';
import { font, foregroundStyle, padding } from '@expo/ui/swift-ui/modifiers';
import { createLiveActivity, addPushToStartTokenListener, type LiveActivityEnvironment } from 'expo-widgets';
import { Platform } from 'react-native';

export type VisitProps = { partnerName: string; label: string; etaText: string; arrivalMs: number };

function VisitLayout(props: VisitProps, _env: LiveActivityEnvironment) {
  'widget';
  const line = (size: number, weight: 'regular' | 'semibold') => [font({ size, weight })];
  return {
    banner: (
      <VStack alignment="leading" modifiers={[padding({ all: 12 })]}>
        <Text modifiers={line(14, 'regular')}>{`${props.partnerName} · ${props.label}`}</Text>
        <Text modifiers={line(24, 'semibold')}>{`Landing in ${props.etaText}`}</Text>
      </VStack>
    ),
    compactLeading: <Text modifiers={line(12, 'semibold')}>{'Visit'}</Text>,
    compactTrailing: <Text modifiers={line(12, 'semibold')}>{props.etaText}</Text>,
    minimal: <Text modifiers={line(12, 'semibold')}>{'Visit'}</Text>,
    expandedCenter: <Text modifiers={line(16, 'semibold')}>{`Landing in ${props.etaText}`}</Text>,
    expandedBottom: (
      <HStack>
        <Text modifiers={[font({ size: 12 }), foregroundStyle('#B9AAB0')]}>{props.label}</Text>
      </HStack>
    ),
  };
}

export const visitActivity = Platform.OS === 'ios' ? createLiveActivity<VisitProps>('VisitLiveActivity', VisitLayout) : null;

export function startVisitActivity(props: VisitProps, arrival: Date) {
  if (!visitActivity) return null;
  // Stale 1 h after arrival; start() returns the instance synchronously per typings.
  return visitActivity.start(props, 'farbeat://visit', new Date(arrival.getTime() + 3_600_000));
}

export async function endVisitActivity() {
  if (!visitActivity) return;
  for (const inst of visitActivity.getInstances()) await inst.end('default');
}

/** Register the push-to-start token with the backend (iOS 17.2+). `save` stores it (e.g. device_tokens). */
export function listenPushToStart(save: (token: string) => void) {
  if (Platform.OS !== 'ios') return { remove() {} };
  return addPushToStartTokenListener((e) => save(e.activityPushToStartToken));
}
