// Settings > Your Mochi: pick your Mochi's color and one thing to wear (CONTRACT-mochi-colours-2026-12-30, section 4;
// CONTRACT-mochi-accessories-2027-01-01; Figma 02 · M 317:1675, unfolded 319:4220).
// The color and the scarf are free. Saves on tap, no Save button. A Pro item without Pro is only tried on in the preview.
// The partner sees the same color and item; a vibe still shows its own color, and the item stays on.
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { Mochi } from '../../src/components/Mochi';
import { MochiProSheet } from '../../src/components/MochiProSheet';
import { TwoPane } from '../../src/components/TwoPane';
import { Button, Caption, H1, PressableScale, Screen } from '../../src/ui';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, MOCHI_COLOURS, MOCHI_COLOUR_ORDER, MOCHI_WEAR_ORDER, MOCHI_WEAR_PRO, type MochiColourKey, type MochiWearKey } from '../../src/theme/tokens';
import { useMyCouple } from '../../src/lib/AppProvider';
import { useMochiColours, useSetMochiColour, useSetMochiWear } from '../../src/lib/mochiColours';
import { keepTap, previewCanHide, previewSticks, wearTap } from '../../src/lib/mochiWearLogic';
import { useProStatus } from '../../src/lib/pro';
import { proRequiredFeature } from '../../src/lib/proLogic';
import { useVisitPanes } from '../../src/lib/useVisitPanes';
import { useT } from '../../src/i18n';
import { errorCode } from '../../src/lib/errors';

/** The colour name a hex stands for, for the preview label (defaults are Butter and Blush). */
function nameKeyOf(hex: string): MochiColourKey {
  return MOCHI_COLOUR_ORDER.find((k) => MOCHI_COLOURS[k] === hex) ?? 'butter';
}

const WEAR_CHOICES: (MochiWearKey | null)[] = [null, ...MOCHI_WEAR_ORDER];

export default function YourMochi() {
  const { c } = useTheme();
  const t = useT();
  const { data: pair } = useMyCouple();
  const { me, them, mine, wearing, themWear, loaded, failed } = useMochiColours();
  const pick = useSetMochiColour();
  const putOn = useSetMochiWear();
  const { pro, known: proKnown } = useProStatus();
  const [err, setErr] = useState('');
  // Said in the preview card: that is where Keep is, and where the item just went back.
  const [wearErr, setWearErr] = useState('');
  const partner = pair?.partner ?? null;
  const partnerName = partner?.display_name?.trim() || t('settings.index.partnerFallback');
  const colourName = (k: MochiColourKey) => t(`settings.mochi.colours.${k}` as const);
  const meName = colourName(nameKeyOf(me));
  const themName = colourName(nameKeyOf(them));
  // The selected swatch: my pick, or Butter while I haven't picked (that is what I look like). None until my profile
  // has loaded, so a slow or failed load never ticks a colour I didn't pick.
  const selected: MochiColourKey | null = loaded ? (mine ?? nameKeyOf(me)) : null;
  // The link colour: rose in Light, lamp gold in Dusk and Midnight (style guide, keyboard focus).
  const ring = c.link;
  // One save at a time: a second tap while the first is saving is ignored, so a late failure can't undo the wrong pick.
  const saving = useRef(false);
  // Large text: two swatches a row so names don't break.
  const { fontScale, height } = useWindowDimensions();
  const perRow = fontScale >= 1.35 ? 2 : 3;
  // Unfolded or half-open like a book: preview left, pickers right, as on the visit pages.
  const two = useVisitPanes();
  const sticks = previewSticks(two, fontScale, height);

  // A Pro item being tried on. Only in this preview: never saved, never sent, gone when the page closes.
  const [trying, setTrying] = useState<MochiWearKey | null>(null);
  const [sheet, setSheet] = useState(false);
  // They pressed Keep and went to the Pro page: when Pro arrives, the item is saved without another tap.
  const keepWhenPro = useRef(false);
  const shown = trying ?? wearing;
  const page = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const reduceMotion = useReducedMotion();
  const wearName = (k: MochiWearKey | null) => t(`settings.mochi.wear.${k ?? 'nothing'}` as const);

  const onPick = async (k: MochiColourKey) => {
    if (k === mine || saving.current) return;
    saving.current = true;
    setErr(''); setWearErr('');
    try {
      await pick(k);
    } catch (e) {
      console.warn('[mochi colour]', errorCode(e) ?? e);
      // 20 changes in a rolling 24 hours (0072): say so, or people just keep trying.
      setErr(errorCode(e) === 'RATE_LIMITED' ? t('settings.mochi.rateLimited') : t('settings.mochi.saveFailed', { name: meName }));
    } finally {
      saving.current = false;
    }
  };

  const saveWear = async (item: MochiWearKey | null) => {
    if (saving.current) return;
    saving.current = true;
    setWearErr('');
    try {
      await putOn(item);
      setTrying(null);
    } catch (e) {
      console.warn('[mochi wear]', errorCode(e) ?? e);
      if (item && proRequiredFeature(e)) { setTrying(item); setSheet(true); return; } // Pro just ended, or wasn't known yet
      setTrying(null);
      setWearErr(errorCode(e) === 'RATE_LIMITED' ? t('settings.mochi.wearRateLimited') : t('settings.mochi.wearFailed'));
    } finally {
      saving.current = false;
    }
  };

  const onWear = (item: MochiWearKey | null) => {
    if (!loaded || saving.current) return;
    keepWhenPro.current = false;
    const what = wearTap(item, wearing, pro);
    if (what === 'save') { setTrying(null); void saveWear(item); return; }
    setWearErr('');
    if (what === 'back') { setTrying(null); return; }
    setTrying(item);
    AccessibilityInfo.announceForAccessibility(tryLine);
    // Large text, a phone on its side, a small split screen: the preview can be off screen, so bring it back.
    if (previewCanHide(two, fontScale, height)) page.current?.scrollTo({ y: 0, animated: !reduceMotion });
  };

  const onKeep = () => {
    if (!trying) return;
    if (keepTap(pro, proKnown) === 'save') void saveWear(trying); else setSheet(true);
  };
  const notNow = () => { keepWhenPro.current = false; setSheet(false); setTrying(null); };

  useEffect(() => {
    if (pro && trying && keepWhenPro.current) { keepWhenPro.current = false; void saveWear(trying); }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when Pro arrives
  }, [pro]);

  const tryLine = partner ? t('settings.mochi.trying', { partner: partnerName }) : t('settings.mochi.tryingSolo');
  const showTags = !pro && (proKnown || !partner);
  const previewLabel = [
    partner ? t('settings.mochi.previewA11y', { mine: meName, partner: partnerName, theirs: themName }) : t('settings.mochi.previewSoloA11y', { mine: meName }),
    ...(shown ? [t('settings.mochi.wearA11y', { item: wearName(shown) })] : []),
    ...(partner && themWear ? [t('settings.mochi.wearThemA11y', { partner: partnerName, item: wearName(themWear.item) })] : []),
  ].join('. ').replace(/\.\. /g, '. ');

  const card = { backgroundColor: c.surface, borderRadius: 24, borderWidth: 1.5, borderColor: c.border } as const;
  const swatch = (on: boolean) => ({ alignItems: 'center', gap: 4, minHeight: 88, paddingVertical: 10, marginHorizontal: 4, borderRadius: 20, borderWidth: 2.5, borderColor: on ? ring : 'transparent' } as const);
  const swatchName = (name: string, on: boolean) => <Text style={{ fontFamily: on ? fonts.bold : fonts.medium, fontSize: 14, color: c.text, textAlign: 'center' }}>{on ? `${name} ✓` : name}</Text>;
  const eyebrow = (text: string) => <Text accessibilityRole="header" style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: c.textMuted, marginTop: 8 }}>{text}</Text>;

  const title = <View style={{ gap: 12 }}><BackRow /><H1>{t('settings.mochi.title')}</H1></View>;
  const preview = (
    <View style={[card, { paddingVertical: 20, paddingHorizontal: 16, gap: 12 }]}>
      <View accessible accessibilityRole="image" accessibilityLabel={previewLabel} style={{ flexDirection: 'row', justifyContent: 'center', gap: 40 }}>
        <View style={{ alignItems: 'center', gap: 6 }}>
          <Mochi mood="happy" color={me} wear={shown ? { item: shown, scarf: them } : null} size={96} />
          <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{t('settings.mochi.you')}</Text>
        </View>
        {partner ? (
          <View style={{ alignItems: 'center', gap: 6 }}>
            <Mochi mood="happy" color={them} wear={themWear} size={96} />
            <Text numberOfLines={1} style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text, maxWidth: 120 }}>{partnerName}</Text>
          </View>
        ) : null}
      </View>
      {trying ? <Text style={{ fontFamily: fonts.medium, fontSize: 14, color: c.textMuted, textAlign: 'center' }}>{tryLine}</Text> : null}
      {wearErr ? <Text accessibilityLiveRegion="polite" style={{ fontFamily: fonts.medium, fontSize: 14, color: c.danger, textAlign: 'center' }}>{wearErr}</Text> : null}
      {trying && trying !== 'scarf' && partner ? <Button title={t(`settings.mochi.keep.${trying}` as const)} onPress={onKeep} /> : null}
    </View>
  );
  const pickers = (
    <View style={{ gap: 12 }}>
      {eyebrow(t('settings.mochi.eyebrow'))}
      <View accessibilityRole="radiogroup" accessibilityLabel={t('settings.mochi.group')} style={[card, { flexDirection: 'row', flexWrap: 'wrap', padding: 12, rowGap: 8 }]}>
        {MOCHI_COLOUR_ORDER.map((k) => {
          const on = k === selected;
          const name = colourName(k);
          return (
            <PressableScale key={k} onPress={() => { void onPick(k); }} haptic accessibilityRole="radio" accessibilityLabel={t('settings.mochi.swatchA11y', { name })} accessibilityState={{ checked: on, selected: on }}
              containerStyle={{ width: `${100 / perRow}%` }} style={swatch(on)}>
              <Mochi mood="happy" color={MOCHI_COLOURS[k]} size={48} still />
              {swatchName(name, on)}
            </PressableScale>
          );
        })}
      </View>
      {eyebrow(t('settings.mochi.wearEyebrow'))}
      <View accessibilityRole="radiogroup" accessibilityLabel={t('settings.mochi.wearGroup')} style={[card, { flexDirection: 'row', flexWrap: 'wrap', padding: 12, rowGap: 8 }]}>
        {WEAR_CHOICES.map((k) => {
          const on = loaded && k === shown;
          const name = wearName(k);
          const tag = !!k && MOCHI_WEAR_PRO[k] && showTags;
          return (
            <PressableScale key={k ?? 'nothing'} onPress={() => onWear(k)} haptic accessibilityRole="radio" accessibilityLabel={tag ? t('settings.mochi.wearProA11y', { name }) : name} accessibilityState={{ checked: on, selected: on }}
              containerStyle={{ width: `${100 / perRow}%` }} style={swatch(on)}>
              <Mochi mood="happy" color={me} wear={k ? { item: k, scarf: them } : null} size={48} still />
              {swatchName(name, on)}
              {tag ? (
                <View style={{ backgroundColor: c.lavenderTint, borderRadius: 12, paddingHorizontal: 9, paddingVertical: 2 }}>
                  <Text maxFontSizeMultiplier={1.5} style={{ fontFamily: fonts.bold, fontSize: 13, color: c.onLavender }}>{t('settings.mochi.proTag')}</Text>
                </View>
              ) : null}
            </PressableScale>
          );
        })}
      </View>
      {failed && !err ? <Text accessibilityLiveRegion="polite" style={{ fontFamily: fonts.medium, fontSize: 14, color: c.danger }}>{t('settings.mochi.loadFailed')}</Text> : null}
      {err ? <Text accessibilityLiveRegion="polite" style={{ fontFamily: fonts.medium, fontSize: 14, color: c.danger }}>{err}</Text> : null}
    </View>
  );
  const note = (
    <Caption>{partner ? (mine ? t('settings.mochi.noteShared', { partner: partnerName }) : t('settings.mochi.noteUnpicked', { partner: partnerName })) : t('settings.mochi.noteSolo')}</Caption>
  );
  return (
    <Screen wide={two} style={{ padding: 0 }}>
      <ScrollView ref={page} showsVerticalScrollIndicator={false} stickyHeaderIndices={sticks ? [1] : undefined} contentContainerStyle={{ paddingHorizontal: two ? 24 : 16, paddingTop: 16, paddingBottom: 32, gap: two ? 0 : 4 }}>
        {two ? (
          <TwoPane keep showRight left={<View style={{ gap: 12 }}>{title}{preview}{note}</View>} right={pickers} />
        ) : [
          <View key="title">{title}</View>,
          // The page colour behind it, so the pickers pass under the preview and not through its corners.
          <View key="preview" style={{ backgroundColor: c.bg, paddingVertical: 8 }}>{preview}</View>,
          <View key="pickers">{pickers}</View>,
          <View key="note" style={{ marginTop: 8 }}>{note}</View>,
        ]}
      </ScrollView>
      <MochiProSheet visible={sheet} onClose={notNow} onSee={() => { keepWhenPro.current = true; setSheet(false); }} />
    </Screen>
  );
}
