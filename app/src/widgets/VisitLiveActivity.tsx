// "Landing in 3h 20m" Live Activity (iOS only). Started via push-to-start at T-8h (ADR-011);
// url 'farbeat://visit' is documented for deep linking.
import { Text, VStack, HStack, ZStack, Spacer, Image, ProgressView } from '@expo/ui/swift-ui';
import { font, foregroundStyle, padding, frame, background, clipShape, tint, offset, labelsHidden, monospacedDigit, multilineTextAlignment } from '@expo/ui/swift-ui/modifiers';
import { createLiveActivity, addPushToStartTokenListener, type LiveActivityEnvironment } from 'expo-widgets';
import { Platform } from 'react-native';

export type VisitProps = {
  partnerName: string; label: string; etaText: string; statusText: string; startMs: number; arrivalMs: number;
  landed: boolean; progress: number; landsText: string; initial: string;
};

function VisitLayout(props: VisitProps, _env: LiveActivityEnvironment) {
  'widget';
  const line = (size: number, weight: 'regular' | 'semibold') => [font({ size, weight })];
  const dim = (size: number) => [font({ size }), foregroundStyle('#B9AAB0')];
  const serif = (size: number) => [font({ family: 'Fraunces-SemiBold', size })]; // falls back to system if the font is missing
  const badge = (size: number, symbol: 'airplane' | 'heart.fill', text?: string) => (
    <HStack modifiers={[frame({ width: size, height: size }), background('#C2456A'), clipShape('circle')]}>
      {text ? <Text modifiers={[font({ size: size * 0.55, weight: 'semibold' }), foregroundStyle('#FFFFFF')]}>{text}</Text>
        : <Image systemName={symbol} size={size * 0.55} color="#FFFFFF" />}
    </HStack>
  );
  const label = `${props.partnerName} \u00B7 ${props.label}`;
  const range = { lower: new Date(props.startMs), upper: new Date(props.arrivalMs) };
  const arrival = new Date(props.arrivalMs);
  // Plane rides the bar: fixed track width so offset = progress x width holds (bar ticks itself, plane moves on app refresh).
  const track = (w: number) => (
    <ZStack alignment="leading" modifiers={[frame({ width: w, height: 18 })]}>
      {/* labelsHidden drops the system '2:--' timer text under the bar */}
      <ProgressView timerInterval={range} countsDown={false} modifiers={[tint('#E0607F'), labelsHidden(), frame({ width: w })]} />
      <Image systemName="airplane" size={14} color="#E0607F"
        modifiers={[offset({ x: Math.max(0, Math.min(1, props.progress)) * (w - 14), y: -6 })]} />
    </ZStack>
  );
  const headline = (size: number) => props.landed ? <Text modifiers={serif(size)}>{props.statusText}</Text> : (
    <HStack spacing={0}>
      <Text modifiers={serif(size)}>{'Landing in '}</Text>
      <Text date={arrival} dateStyle="relative" modifiers={serif(size)} />
    </HStack>
  );
  return {
    banner: (
      // HStack + Spacer pins the text to the leading edge; a bare VStack is centered in the card (R3C-01).
      <HStack modifiers={[padding({ all: 14 })]}>
        <VStack alignment="leading" spacing={6}>
          <HStack spacing={8}>
            {badge(22, 'airplane')}
            <Text modifiers={dim(13)}>{label}</Text>
            <Spacer />
            {props.landed ? <Image systemName="heart.fill" size={16} color="#E0607F" /> : null}
          </HStack>
          {headline(24)}
          {props.landed ? null : track(300)}
          {props.landed ? null : <Text modifiers={dim(12)}>{props.landsText}</Text>}
        </VStack>
        <Spacer />
      </HStack>
    ),
    compactLeading: (
      <HStack spacing={3}>
        <Image systemName="airplane" size={12} color="#E0607F" />
        <Text modifiers={line(12, 'semibold')}>{'Visit'}</Text>
      </HStack>
    ),
    compactTrailing: props.landed
      ? <Text modifiers={line(12, 'semibold')}>{'Landed'}</Text>
      // A clock: iOS keeps it running by itself, and "3 hrs, 31 min" was cut off here (QA-P2-210).
      : <Text timerInterval={range} modifiers={[font({ size: 12, weight: 'semibold' }), monospacedDigit(), foregroundStyle('#FFD89A'), multilineTextAlignment('trailing'), frame({ width: 56, alignment: 'trailing' })]} />,
    minimal: <Image systemName={props.landed ? 'heart.fill' : 'airplane'} size={12} color="#E0607F" />,
    expandedLeading: badge(28, 'airplane', props.initial),
    expandedCenter: headline(16), // counts by itself; a fixed text stood still while the app was closed (QA-P2-211)
    expandedTrailing: props.landed
      ? <Image systemName="heart.fill" size={18} color="#E0607F" />
      : <Image systemName="airplane" size={18} color="#FFD89A" />,
    expandedBottom: (
      <VStack spacing={6}>
        {props.landed ? null : track(280)}
        {/* the rounded corners shaved the first and last letter (QA-P2-212) */}
        <HStack modifiers={[padding({ horizontal: 10 })]}>
          <Text modifiers={dim(12)}>{label}</Text>
          <Spacer />
          {props.landed ? null : <Text modifiers={dim(12)}>{props.landsText}</Text>}
        </HStack>
      </VStack>
    ),
  };
}

export const visitActivity = Platform.OS === 'ios' ? createLiveActivity<VisitProps>('VisitLiveActivity', VisitLayout) : null;

/** Is a visit Live Activity on screen now? False on Android, or when iOS will not say. */
export function visitActivityRunning(activity: { getInstances: () => unknown[] } | null = visitActivity): boolean {
  try { return (activity?.getInstances().length ?? 0) > 0; } catch { return false; }
}

const HOUR = 3_600_000;
export const VISIT_WINDOW_MS = 8 * HOUR;
export const VISIT_GRACE_MS = HOUR;

/** Shared by iOS and Android: is `visit` inside the 8 h pre-arrival window (not yet landed)? */
export function inVisitWindow(now: Date, visit: Date | null): boolean {
  if (!visit) return false;
  const left = visit.getTime() - now.getTime();
  return left > 0 && left <= VISIT_WINDOW_MS;
}

/** True once the visit is over (arrival + 1 h), cleared, or still more than 8 h away. */
export function visitSurfaceShouldEnd(now: Date, visit: Date | null): boolean {
  if (!visit) return true;
  const left = visit.getTime() - now.getTime();
  return left <= -VISIT_GRACE_MS || left > VISIT_WINDOW_MS;
}

export type VisitActivityState = { startedForMs: number | null; hasInstance: boolean };
export type VisitActivityAction = 'start' | 'update' | 'end' | 'none';

/** Pure decision for the iOS Live Activity. `startedForMs` is the visit time we already started one for. */
export function decideVisitActivity(now: Date, visit: Date | null, st: VisitActivityState): VisitActivityAction {
  if (visitSurfaceShouldEnd(now, visit)) return st.hasInstance || st.startedForMs != null ? 'end' : 'none';
  if (st.hasInstance) return 'update';
  if (inVisitWindow(now, visit)) return st.startedForMs === visit!.getTime() ? 'none' : 'start'; // none: user dismissed it
  return 'none';
}

let startedForMs: number | null = null;
let ends = 0; // an update still in flight when the activity is ended must not mark it as started again

/** Drive the Live Activity from the app (no APNs needed). Never throws: Live Activities may be disabled. */
export async function syncVisitActivity(now: Date, visit: Date | null, props: VisitProps): Promise<VisitActivityAction> {
  if (!visitActivity) return 'none';
  try {
    const hasInstance = visitActivity.getInstances().length > 0;
    const action = decideVisitActivity(now, visit, { startedForMs, hasInstance });
    if (action === 'start') {
      startVisitActivity(props, visit!);
      startedForMs = visit!.getTime();
    } else if (action === 'update') {
      // Stale 1 h after arrival (a past staleDate would mark it outdated right away).
      const stale = new Date(visit!.getTime() + VISIT_GRACE_MS);
      const before = ends;
      for (const inst of visitActivity.getInstances()) await inst.update(props, stale);
      if (before === ends) startedForMs = visit!.getTime();
    } else if (action === 'end') {
      await endVisitActivity();
    }
    return action;
  } catch {
    return 'none';
  }
}

export function startVisitActivity(props: VisitProps, arrival: Date) {
  if (!visitActivity) return null;
  // Stale 1 h after arrival; start() returns the instance synchronously per typings.
  return visitActivity.start(props, 'farbeat://visit', new Date(arrival.getTime() + VISIT_GRACE_MS));
}

export async function endVisitActivity() {
  // Forget it, so a later visit at the same time (with a new partner) can start again.
  ends++;
  startedForMs = null;
  if (!visitActivity) return;
  // 'immediate': with 'default' iOS keeps an ended activity on the Lock Screen for up to 4 h, frozen on
  // "Landing in 1h 57m" (R3-iOS-03). The visit is over or was cleared, so remove it now.
  for (const inst of visitActivity.getInstances()) await inst.end('immediate');
}

/** Register the push-to-start token with the backend (iOS 17.2+). `save` stores it (e.g. device_tokens). */
export function listenPushToStart(save: (token: string) => void) {
  if (Platform.OS !== 'ios') return { remove() {} };
  return addPushToStartTokenListener((e) => save(e.activityPushToStartToken));
}
