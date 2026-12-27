// Bottom sheet shell: the dim scrim fades in place and only the panel slides. RN's animationType="slide" moved both,
// so a hard-edged dark block climbed the screen ahead of the sheet.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Modal, Platform, Pressable, View, useWindowDimensions, type KeyboardAvoidingViewProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { KeyboardAvoid } from './KeyboardAvoid';
import {
  DISMISS_FALLBACK_MS, onLeavingChange, onUpChange, panelOffset, sheetDurations, sheetsHeld, sheetsLeaving, sheetsMustClose, startLeaving, startUp,
  stopLeaving, stopUp,
} from '../lib/sheetMotion';

const FILL = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 } as const;

export function SheetModal({
  visible: wanted, onClose, onShow, onClosed, closeLabel, children, dismissable = true,
  scrimColor = 'rgba(59,42,47,0.45)', scrimHidden = false, scrimCloses = true, containerStyle, panelStyle, keyboard,
}: {
  visible: boolean;
  onClose: () => void;
  onShow?: () => void;
  /**
   * After the Modal is really gone: only then can iOS present something else (picker, modal screen).
   * Not called when the app closed the sheet to change pages: it is already going somewhere else.
   */
  onClosed?: () => void;
  closeLabel?: string;
  children: React.ReactNode;
  /** False while busy: scrim tap and Android back do nothing. */
  dismissable?: boolean;
  scrimColor?: string;
  /** Keep the scrim out of the accessibility tree (it still closes on tap). */
  scrimHidden?: boolean;
  /** False: the scrim is only dimming, not something to tap. */
  scrimCloses?: boolean;
  containerStyle?: StyleProp<ViewStyle>;
  /** Sizing of the sliding wrapper (max height, width). */
  panelStyle?: StyleProp<ViewStyle>;
  /** Wrap the panel in KeyboardAvoid. The transform stays inside it, so it measures an unmoved view. */
  keyboard?: { behavior: KeyboardAvoidingViewProps['behavior']; style?: StyleProp<ViewStyle> };
}) {
  const reduce = useReducedMotion();
  const window = useWindowDimensions();
  const [mounted, setMounted] = useState(false);
  const [self] = useState(() => ({}));
  const others = useSyncExternalStore(onLeavingChange, sheetsLeaving);
  const mustClose = useSyncExternalStore(onUpChange, sheetsMustClose);
  const held = useSyncExternalStore(onUpChange, sheetsHeld);
  // Told to close before a page change: stays closed until the owner lets go, so it cannot pop back up afterwards.
  const dropped = useRef(false);
  const forced = useRef(false);
  if (!wanted) dropped.current = false;
  else if (mustClose) dropped.current = true;
  if (mustClose) forced.current = true;
  const visible = wanted && !dropped.current;
  const scrim = useSharedValue(0);
  const open = useSharedValue(0);
  const height = useSharedValue(window.height);
  const measured = useRef(false);
  // A new key each time it opens, so onLayout fires again even if iOS kept the old views.
  const round = useRef(0);
  const closing = useRef(false);
  const dismissing = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef({ visible, onClose, onClosed, onShow });
  latest.current = { visible, onClose, onClosed, onShow };
  // A closing sheet keeps what it last showed; callers often blank their content as they close.
  const shown = useRef(children);
  if (visible) shown.current = children;

  const slideIn = () => {
    const d = sheetDurations(reduce);
    scrim.value = withTiming(1, { duration: d.scrimIn });
    open.value = withTiming(1, { duration: d.panelIn, easing: Easing.out(Easing.cubic) });
  };

  const gone = () => {
    if (!dismissing.current) return;
    dismissing.current = false;
    clearTimeout(timer.current);
    stopLeaving(self);
    // The owner is told only now: some close handlers change pages themselves.
    if (dropped.current) latest.current.onClose();
    else if (!forced.current && !sheetsMustClose()) latest.current.onClosed?.();
    stopUp(self);
  };

  // Layout effect: a sheet that is closing registers before any other sheet's mount effect runs.
  useLayoutEffect(() => {
    if (!mounted) return;
    if (!visible) {
      closing.current = true;
      startLeaving(self);
      const ms = sheetDurations(reduce).out;
      const out = { duration: ms, easing: Easing.in(Easing.cubic) };
      scrim.value = withTiming(0, out);
      open.value = withTiming(0, out);
      timer.current = setTimeout(() => {
        closing.current = false;
        dismissing.current = true;
        measured.current = false;
        setMounted(false);
      }, ms);
      return () => clearTimeout(timer.current);
    }
    if (closing.current) { // reopened while closing
      closing.current = false;
      stopLeaving(self);
      slideIn();
      latest.current.onShow?.();
    }
  }, [visible, mounted]);

  useEffect(() => {
    if (visible && !mounted && !sheetsHeld() && sheetsLeaving() === 0) { round.current += 1; forced.current = false; startUp(self); setMounted(true); }
  }, [visible, mounted, others, held]);

  // Asked to open while everything has to close: it never comes up, so tell the owner straight away.
  useEffect(() => {
    if (dropped.current && !mounted && !dismissing.current) latest.current.onClose();
  }, [wanted, mustClose]);

  useEffect(() => {
    if (mounted || !dismissing.current) return;
    if (Platform.OS !== 'ios') { gone(); return; }
    timer.current = setTimeout(gone, DISMISS_FALLBACK_MS);
  }, [mounted]);

  useEffect(() => () => { clearTimeout(timer.current); stopLeaving(self); stopUp(self); }, [self]);

  const scrimAnim = useAnimatedStyle(() => ({ opacity: scrim.value }));
  const panelAnim = useAnimatedStyle(() => ({
    opacity: reduce ? open.value : 1,
    transform: [{ translateY: panelOffset(open.value, height.value, reduce) }],
  }));

  const panel = (
    <Animated.View
      key={round.current}
      style={[{ flexShrink: 1, width: '100%', maxWidth: 640, alignSelf: 'center' }, panelStyle, panelAnim]}
      // Start only once the height is known, so the panel travels exactly its own height and never jumps.
      onLayout={(e) => {
        height.value = e.nativeEvent.layout.height;
        if (measured.current) return;
        measured.current = true;
        if (latest.current.visible) slideIn();
      }}
    >
      {visible ? children : shown.current}
    </Animated.View>
  );

  return (
    <Modal visible={mounted} transparent animationType="none" onShow={onShow} onDismiss={gone}
      onRequestClose={() => { if (visible && dismissable) onClose(); }} statusBarTranslucent navigationBarTranslucent>
      <View pointerEvents={visible ? 'auto' : 'none'} style={[{ flex: 1, justifyContent: 'flex-end' }, containerStyle]}>
        <Animated.View style={[FILL, { backgroundColor: scrimColor }, scrimAnim]}>
          {scrimCloses ? (
            <Pressable
              accessible={!scrimHidden}
              importantForAccessibility={scrimHidden ? 'no' : 'auto'}
              accessibilityLabel={closeLabel}
              accessibilityRole={scrimHidden ? undefined : 'button'}
              onPress={() => { if (dismissable) onClose(); }}
              style={FILL}
            />
          ) : null}
        </Animated.View>
        {keyboard ? <KeyboardAvoid behavior={keyboard.behavior} style={keyboard.style} pointerEvents="box-none">{panel}</KeyboardAvoid> : panel}
      </View>
    </Modal>
  );
}
