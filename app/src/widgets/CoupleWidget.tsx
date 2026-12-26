// CoupleWidget registration + update helpers (ADR-004).
// iOS: updateTimeline with 96 precomputed entries (24 h @ 15 min); updateSnapshot on vibe change.
// Android: updateSnapshot only (updateTimeline is iOS-only).
import { Appearance, Platform } from 'react-native';
import { createWidget } from 'expo-widgets';
import { CoupleWidgetLayout } from './CoupleWidgetLayout';
import { clearCoupleSnapshot, saveCoupleSnapshot } from '../lib/coupleSnapshot';
import { buildWidgetTimeline, dayPartLabel, type TimelineExtras, type WidgetProps } from '../lib/time';

/** Widget props plus the Settings choice for the card colour. systemDark is Android only (no colour scheme in its widget env). */
/** signedOut (R18-05): the layout shows only 'Signed out / Tap to sign in' (Figma 154:147), no partner data. */
export type CoupleWidgetProps = WidgetProps & { widgetTheme?: 'sky' | 'system' | 'light'; systemDark?: boolean; signedOut?: boolean; unpaired?: boolean };

export const emptyWidgetProps: CoupleWidgetProps = {
  partnerName: '',
  vibe: null,
  vibeLabel: 'Pair up to begin',
  note: null,
  partnerTime: '',
  partnerTzLabel: '',
  isSleeping: false,
  countdownDays: null,
  reunionTitle: null,
  updatedAtMs: 0,
  stale: false,
  widgetTheme: 'sky',
  unpaired: true, // QA-P2-276: the layouts draw only 'Pair up to begin' (Figma 82:268)
};

/** Drop null and undefined values. The native widget bridge converts props to [String: Any] and rejects nulls. */
export function stripNulls<T extends object>(o: T): Partial<T> {
  const out: Partial<T> = {};
  for (const k of Object.keys(o) as (keyof T)[]) {
    if (o[k] !== null && o[k] !== undefined) out[k] = o[k];
  }
  return out;
}

type CoupleWidgetHandle = { updateSnapshot: (p: CoupleWidgetProps) => void; updateTimeline: (e: { date: Date; props: CoupleWidgetProps }[]) => void };
let cached: CoupleWidgetHandle | null | undefined;

/** Create the widget on first use. Never throws: a native failure must not break app start (returns null). */
export function getCoupleWidget(): CoupleWidgetHandle | null {
  if (cached !== undefined) return cached;
  try {
    // Name must match `widgets[].name` in app.config.ts.
    cached = createWidget<CoupleWidgetProps>('CoupleWidget', CoupleWidgetLayout, stripNulls(emptyWidgetProps) as CoupleWidgetProps);
  } catch (e) {
    console.warn('[widget] CoupleWidget unavailable', e);
    cached = null;
  }
  return cached;
}

export type WidgetInputs = {
  props: CoupleWidgetProps;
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
    const widgetTheme = inp.props.widgetTheme ?? 'sky';
    if (Platform.OS === 'ios') {
      widget.updateTimeline(
        buildWidgetTimeline(now, inp.props, inp.partnerTz, inp.nextVisitAt, inp.sleepStart, inp.sleepEnd, inp.extras)
          .map((e) => ({ ...e, props: stripNulls({ ...e.props, widgetTheme, unpaired: false }) as CoupleWidgetProps })),
      );
    } else {
      // Android has no timeline, so a clock would go stale (QA-O05): show the day part instead.
      const snap = stripNulls({ ...inp.props, widgetTheme, unpaired: false, systemDark: Appearance.getColorScheme() === 'dark', partnerTime: dayPartLabel(now, inp.partnerTz) }) as CoupleWidgetProps;
      widget.updateSnapshot(snap);
      saveCoupleSnapshot(snap);
    }
  } catch (e) {
    console.warn('[widget] update failed', e); // never crash the app for a widget
  }
}

/** Immediate update on a vibe change (both OS). */
export function pushVibeSnapshot(props: CoupleWidgetProps) {
  try { getCoupleWidget()?.updateSnapshot(stripNulls(props) as CoupleWidgetProps); } catch (e) { console.warn('[widget] snapshot failed', e); }
}

/** Signed-out card (R18-05): no name, vibe, clock, countdown or hearts. Plain card colours (no partner sky). */
export const signedOutWidgetProps: CoupleWidgetProps = {
  ...emptyWidgetProps,
  partnerName: '',
  vibeLabel: 'Signed out',
  partnerTime: '',
  signedOut: true,
  widgetTheme: 'system',
};

/** Replace whatever the Couple widget shows (snapshot on Android, the whole 24 h timeline on iOS) and drop the saved copy. */
export function resetCoupleWidget(props: CoupleWidgetProps, now: Date = new Date()) {
  clearCoupleSnapshot();
  const widget = getCoupleWidget();
  if (!widget) return;
  try {
    const p = stripNulls(Platform.OS === 'ios' ? props : { ...props, systemDark: Appearance.getColorScheme() === 'dark' }) as CoupleWidgetProps;
    if (Platform.OS === 'ios') widget.updateTimeline([{ date: now, props: p }]);
    else widget.updateSnapshot(p);
  } catch (e) {
    console.warn('[widget] reset failed', e);
  }
}
