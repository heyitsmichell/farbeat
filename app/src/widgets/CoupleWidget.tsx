// CoupleWidget registration + update helpers (ADR-004).
// iOS: updateTimeline with 96 precomputed entries (24 h @ 15 min); updateSnapshot on vibe change.
// Android: updateSnapshot only (updateTimeline is iOS-only).
import { Platform } from 'react-native';
import { createWidget } from 'expo-widgets';
import { CoupleWidgetLayout } from './CoupleWidgetLayout';
import { buildWidgetTimeline, dayPartLabel, type TimelineExtras, type WidgetProps } from '../lib/time';

export const emptyWidgetProps: WidgetProps = {
  partnerName: 'Your person',
  vibe: null,
  vibeLabel: 'Pair up to begin',
  note: null,
  partnerTime: '--:--',
  partnerTzLabel: '',
  isSleeping: false,
  countdownDays: null,
  reunionTitle: null,
  updatedAtMs: 0,
  stale: false,
};

// Name must match `widgets[].name` in app.config.ts.
export const coupleWidget = createWidget<WidgetProps>('CoupleWidget', CoupleWidgetLayout, emptyWidgetProps);

export type WidgetInputs = {
  props: WidgetProps;
  partnerTz: string;
  nextVisitAt: Date | null;
  sleepStart?: string;
  sleepEnd?: string;
  /** Sky + plane inputs so each iOS timeline entry recomputes phase and plane step. */
  extras?: TimelineExtras;
};

/** Rewrite the widget. Call on app foreground, after background pushes, and on vibe changes. */
export function refreshCoupleWidget(inp: WidgetInputs, now: Date = new Date()) {
  try {
    if (Platform.OS === 'ios') {
      coupleWidget.updateTimeline(
        buildWidgetTimeline(now, inp.props, inp.partnerTz, inp.nextVisitAt, inp.sleepStart, inp.sleepEnd, inp.extras),
      );
    } else {
      // Android has no timeline, so a clock would go stale (QA-O05): show the day part instead.
      coupleWidget.updateSnapshot({ ...inp.props, partnerTime: dayPartLabel(now, inp.partnerTz) });
    }
  } catch (e) {
    console.warn('[widget] update failed', e); // never crash the app for a widget
  }
}

/** Immediate update on a vibe change (both OS). */
export function pushVibeSnapshot(props: WidgetProps) {
  try { coupleWidget.updateSnapshot(props); } catch (e) { console.warn('[widget] snapshot failed', e); }
}
