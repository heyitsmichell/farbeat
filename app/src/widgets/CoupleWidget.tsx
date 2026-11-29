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

/** Drop null and undefined values. The native widget bridge converts props to [String: Any] and rejects nulls. */
export function stripNulls<T extends object>(o: T): Partial<T> {
  const out: Partial<T> = {};
  for (const k of Object.keys(o) as (keyof T)[]) {
    if (o[k] !== null && o[k] !== undefined) out[k] = o[k];
  }
  return out;
}

type CoupleWidgetHandle = { updateSnapshot: (p: WidgetProps) => void; updateTimeline: (e: { date: Date; props: WidgetProps }[]) => void };
let cached: CoupleWidgetHandle | null | undefined;

/** Create the widget on first use. Never throws: a native failure must not break app start (returns null). */
export function getCoupleWidget(): CoupleWidgetHandle | null {
  if (cached !== undefined) return cached;
  try {
    // Name must match `widgets[].name` in app.config.ts.
    cached = createWidget<WidgetProps>('CoupleWidget', CoupleWidgetLayout, stripNulls(emptyWidgetProps) as WidgetProps);
  } catch (e) {
    console.warn('[widget] CoupleWidget unavailable', e);
    cached = null;
  }
  return cached;
}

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
  const widget = getCoupleWidget();
  if (!widget) return;
  try {
    if (Platform.OS === 'ios') {
      widget.updateTimeline(
        buildWidgetTimeline(now, inp.props, inp.partnerTz, inp.nextVisitAt, inp.sleepStart, inp.sleepEnd, inp.extras)
          .map((e) => ({ ...e, props: stripNulls(e.props) as WidgetProps })),
      );
    } else {
      // Android has no timeline, so a clock would go stale (QA-O05): show the day part instead.
      widget.updateSnapshot(stripNulls({ ...inp.props, partnerTime: dayPartLabel(now, inp.partnerTz) }) as WidgetProps);
    }
  } catch (e) {
    console.warn('[widget] update failed', e); // never crash the app for a widget
  }
}

/** Immediate update on a vibe change (both OS). */
export function pushVibeSnapshot(props: WidgetProps) {
  try { getCoupleWidget()?.updateSnapshot(stripNulls(props) as WidgetProps); } catch (e) { console.warn('[widget] snapshot failed', e); }
}
