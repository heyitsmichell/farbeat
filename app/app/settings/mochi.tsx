// Settings > Your Mochi: pick your Mochi's color (CONTRACT-mochi-colours-2026-12-30, section 4; Figma 02 · L 285:1323 Light, 285:1456 Dusk).
// Free for everyone. Saves on tap, no Save button. The partner sees the same color; a vibe still shows its own color.
import { useRef, useState } from 'react';
import { ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { Mochi } from '../../src/components/Mochi';
import { Caption, H1, PressableScale, Screen } from '../../src/ui';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, MOCHI_COLOURS, MOCHI_COLOUR_ORDER, type MochiColourKey } from '../../src/theme/tokens';
import { useMyCouple } from '../../src/lib/AppProvider';
import { useMochiColours, useSetMochiColour } from '../../src/lib/mochiColours';
import { useT } from '../../src/i18n';
import { errorCode } from '../../src/lib/errors';

/** The colour name a hex stands for, for the preview label (defaults are Butter and Blush). */
function nameKeyOf(hex: string): MochiColourKey {
  return MOCHI_COLOUR_ORDER.find((k) => MOCHI_COLOURS[k] === hex) ?? 'butter';
}

export default function YourMochi() {
  const { c } = useTheme();
  const t = useT();
  const { data: pair } = useMyCouple();
  const { me, them, mine, loaded, failed } = useMochiColours();
  const pick = useSetMochiColour();
  const [err, setErr] = useState('');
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
  const perRow = useWindowDimensions().fontScale >= 1.35 ? 2 : 3;

  const onPick = async (k: MochiColourKey) => {
    if (k === mine || saving.current) return;
    saving.current = true;
    setErr('');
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

  const card = { backgroundColor: c.surface, borderRadius: 24, borderWidth: 1.5, borderColor: c.border } as const;
  return (
    <Screen style={{ padding: 0 }}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 32, gap: 12 }}>
        <BackRow />
        <H1>{t('settings.mochi.title')}</H1>
        <View accessible accessibilityRole="image"
          accessibilityLabel={partner ? t('settings.mochi.previewA11y', { mine: meName, partner: partnerName, theirs: themName }) : t('settings.mochi.previewSoloA11y', { mine: meName })}
          style={[card, { flexDirection: 'row', justifyContent: 'center', gap: 40, paddingVertical: 20 }]}>
          <View style={{ alignItems: 'center', gap: 6 }}>
            <Mochi mood="happy" color={me} size={96} />
            <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{t('settings.mochi.you')}</Text>
          </View>
          {partner ? (
            <View style={{ alignItems: 'center', gap: 6 }}>
              <Mochi mood="happy" color={them} size={96} />
              <Text numberOfLines={1} style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text, maxWidth: 120 }}>{partnerName}</Text>
            </View>
          ) : null}
        </View>
        <Text accessibilityRole="header" style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: c.textMuted, marginTop: 8 }}>{t('settings.mochi.eyebrow')}</Text>
        <View accessibilityRole="radiogroup" accessibilityLabel={t('settings.mochi.group')} style={[card, { flexDirection: 'row', flexWrap: 'wrap', padding: 12, rowGap: 8 }]}>
          {MOCHI_COLOUR_ORDER.map((k) => {
            const on = k === selected;
            const name = colourName(k);
            return (
              <PressableScale key={k} onPress={() => { void onPick(k); }} haptic accessibilityRole="radio" accessibilityLabel={t('settings.mochi.swatchA11y', { name })} accessibilityState={{ checked: on, selected: on }}
                containerStyle={{ width: `${100 / perRow}%` }}
                style={{ alignItems: 'center', gap: 4, minHeight: 88, paddingVertical: 10, marginHorizontal: 4, borderRadius: 20, borderWidth: 2.5, borderColor: on ? ring : 'transparent' }}>
                <Mochi mood="happy" color={MOCHI_COLOURS[k]} size={48} still />
                <Text style={{ fontFamily: on ? fonts.bold : fonts.medium, fontSize: 14, color: c.text }}>{on ? `${name} ✓` : name}</Text>
              </PressableScale>
            );
          })}
        </View>
        {failed && !err ? <Text accessibilityLiveRegion="polite" style={{ fontFamily: fonts.medium, fontSize: 14, color: c.danger }}>{t('settings.mochi.loadFailed')}</Text> : null}
        {err ? <Text accessibilityLiveRegion="polite" style={{ fontFamily: fonts.medium, fontSize: 14, color: c.danger }}>{err}</Text> : null}
        {partner ? (
          <>
            <Caption>{mine ? t('settings.mochi.noteShared', { partner: partnerName }) : t('settings.mochi.noteUnpicked', { partner: partnerName })}</Caption>
            <Caption>{t('settings.mochi.noteSame')}</Caption>
          </>
        ) : <Caption>{t('settings.mochi.noteSolo')}</Caption>}
      </ScrollView>
    </Screen>
  );
}
