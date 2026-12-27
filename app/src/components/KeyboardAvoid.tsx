// R15-37: React Native's KeyboardAvoidingView compares its onLayout frame (relative to its PARENT) with the keyboard's
// screenY (relative to the WINDOW). Inside <Screen> the parent starts below the top safe-area inset plus the screen
// padding, so the avoiding padding came out short by that much (40 dp on the foldable, about 75 pt on a notched iPhone)
// and the last field or button could not be scrolled clear of the keyboard. This wrapper measures where its parent
// really starts in the window and passes that as keyboardVerticalOffset. Use it instead of KeyboardAvoidingView.
import { useCallback, useEffect, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { Keyboard, KeyboardAvoidingView, type KeyboardAvoidingViewProps, type LayoutChangeEvent } from 'react-native';

/** Offset to hand KeyboardAvoidingView: the window y of its parent's top (its window y minus its layout y). */
export function parentWindowOffset(windowY: number, layoutY: number): number {
  return Math.max(0, Math.round(windowY - layoutY));
}

export function KeyboardAvoid({ keyboardVerticalOffset = 0, onLayout, ...rest }: KeyboardAvoidingViewProps) {
  const [offset, setOffset] = useState(0);
  const kav = useRef<ComponentRef<typeof KeyboardAvoidingView>>(null);
  const total = offset + keyboardVerticalOffset;
  // QA-P2-298: autoFocus shows the keyboard before the measurement lands, and React Native does not recompute its
  // padding when the offset prop changes, so ask it to (a private method, hence the optional call).
  useEffect(() => {
    if (total !== 0) (kav.current as unknown as { _updateBottomIfNecessary?: () => void } | null)?._updateBottomIfNecessary?.();
  }, [total]);
  const measure = useCallback((e: LayoutChangeEvent) => {
    onLayout?.(e);
    const layoutY = e.nativeEvent.layout.y;
    // KAV forwards onLayout after an await, when currentTarget has been cleared; target is the same host View.
    const host = e.target as unknown as { measureInWindow?: (cb: (x: number, y: number) => void) => void };
    host?.measureInWindow?.((_x, y) => {
      if (Number.isFinite(y)) setOffset((o) => { const n = parentWindowOffset(y, layoutY); return n === o ? o : n; });
    });
  }, [onLayout]);
  return <KeyboardAvoidingView ref={kav} onLayout={measure} keyboardVerticalOffset={total} {...rest} />;
}

/**
 * onFocus handler for a field at the bottom of a ScrollView: scroll to the end once the keyboard is up and the avoiding
 * padding has landed (a fixed timeout on focus fired too early on Android and left the field under the keyboard).
 */
export function scrollToEndWhenKeyboardUp(scroller: RefObject<{ scrollToEnd: (o?: { animated?: boolean }) => void } | null>) {
  return () => {
    const go = () => setTimeout(() => scroller.current?.scrollToEnd({ animated: true }), 150);
    if (Keyboard.isVisible()) { go(); return; }
    const sub = Keyboard.addListener('keyboardDidShow', () => { sub.remove(); go(); });
    setTimeout(() => sub.remove(), 2000);
  };
}

/**
 * Scroll offset that keeps a focused field AND the action button under it above the keyboard (QA-P2-82). All numbers are
 * in scroll-content coordinates. Prefers showing the button's bottom edge; never scrolls the field itself off the top.
 */
export function revealScrollY(o: { fieldTop: number; actionBottom: number; visibleHeight: number; margin?: number }): number {
  const margin = o.margin ?? 12;
  const wantButton = o.actionBottom + margin - o.visibleHeight;
  const keepField = o.fieldTop - margin;
  return Math.max(0, Math.round(Math.min(wantButton, keepField)));
}
