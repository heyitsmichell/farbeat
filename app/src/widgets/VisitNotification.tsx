// Android visit-day "paper plane" ongoing notification (ADR-020). Baseline: createCustomNotification (all Android versions)
// with a LinearProgressIndicator + plane glyph. Optional enhancement: native Android 16+ ProgressStyle via couple-widget-actions.
// iOS uses the Live Activity (VisitLiveActivity.tsx); everything here is a no-op on iOS.
import { Platform } from 'react-native';
import { Column, Row, Text, LinearProgressIndicator } from '@expo/ui/jetpack-compose';
import { createCustomNotification } from 'expo-widgets';
import { cancelVisitLiveUpdate, postVisitLiveUpdate } from '../../modules/couple-widget-actions';

export type VisitNotificationProps = {
  partnerName: string;
  label: string;
  etaText: string;
  progress: number; // 0..1 (planeProgress)
  planeStep: number; // 0..20
};

const NOTIFICATION_ID = 'visit-day';

export const VisitNotification = createCustomNotification<VisitNotificationProps>('VisitNotification', (props) => {
  'widget';
  const pct = props.progress;
  const header = `✈  ${props.partnerName} · ${props.label}`;
  return {
    collapsed: (
      <Column>
        <Row>
          <Text>{header}</Text>
        </Row>
        <LinearProgressIndicator progress={pct} />
        <Text>{`Landing in ${props.etaText}`}</Text>
      </Column>
    ),
  };
});

const NATIVE_LIVE_UPDATE = process.env.EXPO_PUBLIC_ANDROID_LIVE_UPDATE === '1'; // feature flag (ADR-020)

/** Post or update the visit notification. Returns which surface was used. */
export async function updateVisitNotification(
  props: VisitNotificationProps,
  arrival: Date,
): Promise<'native' | 'custom' | 'none'> {
  if (Platform.OS !== 'android') return 'none';
  try {
    if (NATIVE_LIVE_UPDATE && postVisitLiveUpdate(props.progress, props.etaText)) {
      await VisitNotification.cancelAll().catch(() => {});
      return 'native';
    }
    await VisitNotification.post(props, {
      id: NOTIFICATION_ID, ongoing: true, alertOnlyOnce: true,
      title: `${props.partnerName} · ${props.label}`, text: `Landing in ${props.etaText}`,
      timeoutAfter: Math.max(60_000, arrival.getTime() + 3_600_000 - Date.now()), // ends 1 h after arrival
      url: 'farbeat://visit',
    });
    return 'custom';
  } catch (e) {
    console.warn('[visit-notification] failed', e);
    return 'none';
  }
}

export async function endVisitNotification() {
  if (Platform.OS !== 'android') return;
  cancelVisitLiveUpdate();
  try { await VisitNotification.cancelAll(); } catch { /* ignore */ }
}
