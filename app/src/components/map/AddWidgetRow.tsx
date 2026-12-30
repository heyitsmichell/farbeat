// "Keep this line close" on Our world, and the sheet with the steps to add the distance widget.
// Shown until a widget is placed or the steps were seen.
import { useCallback, useEffect, useState } from 'react';
import { AppState, Platform, Text, useWindowDimensions, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { canPinDistance, distanceWidgetCount, pinDistance } from '../../../modules/couple-widget-actions';
import { useT } from '../../i18n';
import { useDistanceUnit } from '../../lib/distanceUnits';
import { widgetSteps } from '../../lib/mapLogic';
import { markWidgetStepsSeen, widgetStepsSeen } from '../../lib/mapStore';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii, spacing } from '../../theme/tokens';
import { Body, Button, Caption, PressableScale } from '../../ui';
import { Mochi } from '../Mochi';
import { Sheet } from '../visit/Sheet';
import { TextButton } from './Bits';
import { useMochiColours } from '../../lib/mochiColours';

export function AddWidgetRow({ userId, partner, onShown }: { userId: string; partner: string | null; onShown?: (shown: boolean) => void }) {
  const { me: mochiMe, them: mochiThem } = useMochiColours();
  const t = useT();
  const { c } = useTheme();
  const [count, setCount] = useState<number | null>(null); // null = can't tell: no row
  const [seen, setSeen] = useState(() => widgetStepsSeen(userId));
  const [open, setOpen] = useState(false);
  const [canPin, setCanPin] = useState(false);
  const ios = Platform.OS === 'ios';

  // Counted again every time the page comes to the front.
  useFocusEffect(useCallback(() => {
    let on = true;
    const look = () => { void distanceWidgetCount().then((n) => { if (on) setCount(n); }); };
    look();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') look(); });
    return () => { on = false; sub.remove(); };
  }, []));

  const show = !!userId && count === 0 && !seen && !widgetStepsSeen(userId);
  useEffect(() => { onShown?.(show); }, [show, onShown]);
  const openSteps = () => { setCanPin(!ios && canPinDistance()); setOpen(true); };
  const close = () => { markWidgetStepsSeen(userId); setSeen(true); setOpen(false); };
  const add = async () => {
    if (await pinDistance()) close();
    else setCanPin(false); // the launcher could not be asked: the steps by hand stay
  };

  return (
    <>
      {show ? (
        <PressableScale onPress={openSteps} accessibilityLabel={`${t('distance.rowTitle')}. ${t('distance.rowSub')}`}
          style={{ minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radii.md, borderWidth: 1.5, borderColor: c.border, backgroundColor: c.surface }}>
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ flexDirection: 'row', gap: 2 }}>
            <Mochi size={22} color={mochiThem} still /><Mochi size={22} color={mochiMe} still />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{t('distance.rowTitle')}</Text>
            <Caption>{t('distance.rowSub')}</Caption>
          </View>
          <ChevronRight size={18} color={c.textMuted} />
        </PressableScale>
      ) : null}
      <Sheet visible={open} onClose={close}>
        <Sample ios={ios} partner={partner} />
        <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 26, color: c.text }}>{t(ios ? 'distance.iosTitle' : 'distance.androidTitle')}</Text>
        <Body muted>{t(ios ? 'distance.iosBody' : 'distance.androidBody')}</Body>
        {widgetSteps(ios, canPin).map((key, i) => (
          <View key={key} accessible accessibilityLabel={`${i + 1}. ${t(key)}`} style={{ flexDirection: 'row', gap: spacing.md }}>
            <View style={{ minWidth: 28, height: 28, borderRadius: 14, paddingHorizontal: 4, backgroundColor: c.blushTint, alignItems: 'center', justifyContent: 'center' }}>
              <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.bold, fontSize: 14, color: c.onBlush }}>{i + 1}</Text>
            </View>
            <Body style={{ flex: 1 }}>{t(key)}</Body>
          </View>
        ))}
        {canPin ? (
          <>
            <Button title={t('distance.androidAdd')} onPress={() => void add()} />
            <TextButton title={t('common.notNow')} onPress={close} />
          </>
        ) : <Button title={t('letters.notYet.gotIt')} onPress={close} />}
      </Sheet>
    </>
  );
}

/** The dotted line between the two Mochis. It takes the room that is left and draws to the width it gets. */
function Arc({ color }: { color: string }) {
  const [width, setWidth] = useState(0);
  const dots = Math.max(2, Math.round(width / 6));
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ flex: 1, minWidth: 0, height: 14 }}>
      {width > 4 ? (
        <Svg width={width} height={14}>
          {Array.from({ length: dots + 1 }, (_, i) => {
            const at = i / dots;
            return <Circle key={i} cx={2 + at * (width - 4)} cy={12 - 40 * at * (1 - at)} r={1.1} fill={color} />;
          })}
        </Svg>
      ) : null}
    </View>
  );
}

/** The Lock Screen is one colour: the partner filled, me as an outline. */
function LockMochi({ filled }: { filled?: boolean }) {
  const eyes = filled ? '#4A3560' : '#FFFFFF';
  return (
    <Svg width={18} height={15} viewBox="0 0 120 102">
      <Path d="M14 72 C13 35 35 12 59 12 C85 11 107 33 106 73 C105 89 93 94.5 61 94 C28 93 15 87 14 72 Z" fill={filled ? '#FFFFFF' : 'none'} stroke="#FFFFFF" strokeWidth={7} />
      <Circle cx={44} cy={60} r={7} fill={eyes} /><Circle cx={76} cy={60} r={7} fill={eyes} />
    </Svg>
  );
}

/** A picture of the widget with made-up numbers, as drawn. It has no news in it, so screen readers skip it. */
function Sample({ ios, partner }: { ios: boolean; partner: string | null }) {
  const { me: mochiMe, them: mochiThem } = useMochiColours();
  const t = useT();
  const { fontScale } = useWindowDimensions();
  const mi = useDistanceUnit() === 'mi';
  const number = t(mi ? 'distance.unitsMiSample' : 'distance.unitsKmSample');
  const days = t('distance.daysToGo', { count: 12 });
  // The Lock Screen sample is dark whatever the app looks like.
  const lockText = { fontFamily: fonts.bold, color: '#FFFFFF' };
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{ borderRadius: radii.md, padding: spacing.lg, backgroundColor: ios ? '#4A3560' : '#E8DCE9', alignItems: 'center' }}>
      {ios ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.lg, alignSelf: 'stretch', minHeight: 130 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text maxFontSizeMultiplier={1.2} style={[lockText, { fontSize: 17 }]}>{number}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><LockMochi filled /><Arc color="#FFFFFF" /><LockMochi /></View>
            <Text maxFontSizeMultiplier={1.2} style={[lockText, { fontSize: 13 }]}>{days}</Text>
          </View>
          <View style={{ flexShrink: 0, minWidth: 72, minHeight: 72, borderRadius: 36, padding: 6, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' }}>
            <Text maxFontSizeMultiplier={1.2} style={[lockText, { fontSize: 18 }]}>{mi ? '7.4k' : '11.9k'}</Text>
            <Text maxFontSizeMultiplier={1.2} style={[lockText, { fontSize: 12 }]}>{mi ? 'mi' : 'km'}</Text>
          </View>
        </View>
      ) : (
        // As wide as the small widget; it grows with the letters, never past the box.
        <View style={{ width: Math.round(171 * Math.max(1, Math.min(fontScale, 1.2))), maxWidth: '100%', borderRadius: radii.hero, padding: 14, backgroundColor: '#FFF7F1' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Mochi size={28} color={mochiThem} still /><Arc color="#C2456A" /><Mochi size={28} color={mochiMe} still /></View>
          <Text maxFontSizeMultiplier={1.2} style={{ fontFamily: fonts.bold, fontSize: 24, color: '#3B2A2F', marginTop: spacing.sm }}>{number}</Text>
          <Text maxFontSizeMultiplier={1.2} style={{ fontFamily: fonts.medium, fontSize: 12, color: '#7A6268', marginTop: spacing.lg }}>{partner ? t('distance.betweenName', { name: partner }) : t('distance.betweenThey')}</Text>
          <Text maxFontSizeMultiplier={1.2} style={{ fontFamily: fonts.bold, fontSize: 12, color: '#3B2A2F' }}>{days}</Text>
        </View>
      )}
    </View>
  );
}
