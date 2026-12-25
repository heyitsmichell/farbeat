// The top card of the deck. Swipe it, press the buttons, or use the screen reader's actions.
import { useLayoutEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming, Easing } from 'react-native-reanimated';
import { X } from 'lucide-react-native';
import { useT } from '../../i18n';
import type { DateKit } from '../../lib/datesApi';
import { costKey, swipeCardFit } from '../../lib/dates';
import { PressableScale, StickerTile, TileText } from '../../ui';
import { HeartIcon } from '../icons';
import { useTheme } from '../../theme/useTheme';
import { haptics } from '../../theme/haptics';
import { fonts, motion, radii, spacing } from '../../theme/tokens';
import { useWindowClass } from '../../lib/windowClass';
import { Tag } from './KitCards';
import { kitLook, KitArt } from './look';

const THRESHOLD = 110;
const FLY_MS = 200;

export function SwipeDeck({ kit, next, onChoose, header }: { kit: DateKit; next?: DateKit; onChoose: (liked: boolean) => void;
  /** The page's title and notes, scrolled with the card. */
  header: React.ReactNode }) {
  const { rail: roomy } = useWindowClass();
  const [columnH, setColumnH] = useState(0);
  const [buttonsH, setButtonsH] = useState(0);
  const [headH, setHeadH] = useState(0);
  const [wordsH, setWordsH] = useState(0);
  // The card around the drawing: border, padding, the drawing's own space, the gap and the words.
  const other = wordsH ? wordsH + 6 + spacing.xl * 2 + spacing.lg * 2 + spacing.md : undefined;
  // Until measured: the card as it has always been.
  const fit = columnH && buttonsH && headH ? swipeCardFit(columnH - buttonsH - headH - spacing.lg - spacing.xl, roomy, other) : { minHeight: 360, artWidth: 260 };
  const { c } = useTheme();
  const t = useT();
  const reduce = useReducedMotion();
  const x = useSharedValue(0);
  const crossed = useSharedValue(false);
  const gone = useSharedValue(false); // this card has been answered: no second choice until the next one is in
  // A new card, or the same one back after a failed save, starts in the middle.
  useLayoutEffect(() => { x.value = 0; gone.value = false; }, [kit.id, x, gone]);
  const tick = () => haptics.swipeThreshold();
  const fly = (liked: boolean) => {
    'worklet';
    x.value = withTiming(liked ? 500 : -500, { duration: FLY_MS, easing: Easing.out(Easing.quad) }, (finished) => { if (finished) runOnJS(onChoose)(liked); });
  };
  const choose = (liked: boolean) => {
    if (gone.value) return;
    gone.value = true;
    if (reduce) onChoose(liked); else fly(liked);
  };
  const pan = Gesture.Pan()
    .activeOffsetX([-12, 12])
    .onUpdate((e) => {
      if (gone.value) return;
      x.value = e.translationX;
      const over = Math.abs(e.translationX) > THRESHOLD;
      if (over && !crossed.value) runOnJS(tick)();
      crossed.value = over;
    })
    .onEnd((e) => {
      if (gone.value) return;
      crossed.value = false;
      if (Math.abs(e.translationX) <= THRESHOLD) { x.value = reduce ? 0 : withSpring(0, motion.spring); return; }
      const liked = e.translationX > 0;
      gone.value = true;
      if (reduce) runOnJS(onChoose)(liked); else fly(liked);
    });
  const style = useAnimatedStyle(() => ({ transform: reduce ? [{ translateX: x.value }] : [{ translateX: x.value }, { rotate: `${x.value / 20}deg` }] }));

  const chips = [t('dates.minutes', { count: kit.minutes }), kit.custom ? '' : t(costKey(kit.budget)), kit.needs_kitchen ? t('dates.kitchen') : ''].filter(Boolean);
  const label = [kit.title, kit.custom ? t('dates.madeTogether') : kit.summary, ...chips, kit.playable ? '' : t('dates.proA11y')].filter(Boolean).join(', ');
  return (
    // The buttons are outside the scrolling area, so they are always on screen.
    <View style={{ flex: 1 }} onLayout={(e) => setColumnH(e.nativeEvent.layout.height)}>
      <ScrollView showsVerticalScrollIndicator={false} style={{ flexGrow: roomy ? 1 : 0, flexShrink: 1 }} contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xl }}>
      <View onLayout={(e) => setHeadH(e.nativeEvent.layout.height)}>{header}</View>
      <View>
        {next ? (
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', top: spacing.lg, bottom: -spacing.md, left: 0, right: spacing.xl, transform: [{ rotate: '3deg' }] }}>
            <StickerTile pastel={kitLook(next.slug).pastel} style={{ flex: 1 }}>{null}</StickerTile>
          </View>
        ) : null}
        <GestureDetector gesture={pan}>
          <Animated.View style={style}>
            <View accessible accessibilityLabel={label}
              accessibilityActions={[{ name: 'like', label: t('dates.loveThis') }, { name: 'skip', label: t('dates.notForUs') }]}
              onAccessibilityAction={(e) => { if (gone.value) return; gone.value = true; onChoose(e.nativeEvent.actionName === 'like'); }}>
              {/* Opaque, so in Midnight (a see-through tile) only the edge of the next card peeks out. */}
              <View style={{ backgroundColor: c.bg, borderRadius: radii.sticker }}>
              <StickerTile pastel={kitLook(kit.slug).pastel} style={{ minHeight: fit.minHeight, padding: spacing.xl, gap: spacing.md, justifyContent: 'flex-end' }}>
                {kit.playable ? null : <View style={{ position: 'absolute', top: spacing.md, right: spacing.md }}><Tag kind="pro" /></View>}
                {fit.artWidth ? <View style={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingVertical: spacing.lg }}><KitArt slug={kit.slug} width={fit.artWidth} /></View> : null}
                <View style={{ gap: spacing.md }} onLayout={(e) => setWordsH(e.nativeEvent.layout.height)}>
                  <TileText style={{ fontFamily: fonts.display, fontSize: 26 }}>{kit.title}</TileText>
                  <TileText style={{ fontFamily: fonts.medium, fontSize: 15 }}>{kit.custom ? t('dates.madeTogether') : kit.summary ?? ''}</TileText>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
                    {chips.map((chip) => (
                      <View key={chip} style={{ minHeight: 30, borderRadius: radii.pill, backgroundColor: c.surface, paddingHorizontal: spacing.md, justifyContent: 'center' }}>
                        <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: c.text }}>{chip}</Text>
                      </View>
                    ))}
                  </View>
                </View>
              </StickerTile>
              </View>
            </View>
          </Animated.View>
        </GestureDetector>
      </View>
      </ScrollView>
      <View onLayout={(e) => setButtonsH(e.nativeEvent.layout.height)} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, paddingHorizontal: spacing.lg, paddingBottom: spacing.lg }}>
        <PressableScale containerStyle={{ flexGrow: 1, flexBasis: 140 }} onPress={() => choose(false)} haptic accessibilityLabel={t('dates.notForUs')}
          style={{ flexGrow: 1, minHeight: 52, padding: spacing.sm, borderRadius: radii.pill, borderWidth: 2, borderColor: c.edgeButton, backgroundColor: c.surface, flexDirection: 'row', gap: spacing.sm, alignItems: 'center', justifyContent: 'center' }}>
          <X size={18} color={c.text} strokeWidth={2.6} />
          <Text style={{ flexShrink: 1, fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{t('dates.notForUs')}</Text>
        </PressableScale>
        <PressableScale containerStyle={{ flexGrow: 1, flexBasis: 140 }} onPress={() => choose(true)} haptic accessibilityLabel={t('dates.loveThis')}
          style={{ flexGrow: 1, minHeight: 52, padding: spacing.sm, borderRadius: radii.pill, backgroundColor: c.primary, flexDirection: 'row', gap: spacing.sm, alignItems: 'center', justifyContent: 'center' }}>
          <HeartIcon size={18} color={c.onPrimary} fill={c.onPrimary} />
          <Text style={{ flexShrink: 1, fontFamily: fonts.bold, fontSize: 15, color: c.onPrimary }}>{t('dates.loveThis')}</Text>
        </PressableScale>
      </View>
    </View>
  );
}
