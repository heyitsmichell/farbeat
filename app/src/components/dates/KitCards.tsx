// The library's rows and tiles, the private heart, and the small labels.
import { Text, View } from 'react-native';
import { HeartIcon } from '../icons';
import { useT } from '../../i18n';
import type { DateKit } from '../../lib/datesApi';
import { costKey } from '../../lib/dates';
import { PressableScale, StickerTile, TileIcon, TileText } from '../../ui';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii, spacing } from '../../theme/tokens';
import { kitLook, MochiPair } from './look';

export function Tag({ kind }: { kind: 'free' | 'pro' }) {
  const { c } = useTheme();
  const t = useT();
  return (
    <View style={{ backgroundColor: kind === 'free' ? c.mintTint : c.lavenderTint, borderRadius: radii.pill, paddingHorizontal: spacing.sm, minHeight: 22, justifyContent: 'center', alignSelf: 'center' }}>
      <Text style={{ fontFamily: fonts.bold, fontSize: 11, color: kind === 'free' ? c.onMint : c.onLavender }}>{t(kind === 'free' ? 'dates.free' : 'dates.pro')}</Text>
    </View>
  );
}

/** My private like. It says nothing about the other person. */
export function LikeButton({ title, liked, disabled, onPress }: { title: string; liked: boolean; disabled?: boolean; onPress: () => void }) {
  const { c } = useTheme();
  const t = useT();
  return (
    <PressableScale onPress={onPress} disabled={disabled} haptic accessibilityLabel={`${title}. ${t(liked ? 'dates.unlike' : 'dates.like')}`} accessibilityState={{ selected: liked }}
      style={{ width: 44, height: 44, borderRadius: 22, borderWidth: 2, borderColor: liked ? c.primary : c.edgeButton, backgroundColor: liked ? c.blushTint : c.surface, alignItems: 'center', justifyContent: 'center' }}>
      <HeartIcon size={20} color={liked ? c.primary : c.textMuted} fill={liked ? c.primary : 'none'} />
    </PressableScale>
  );
}

export function useKitLine() {
  const t = useT();
  return (k: DateKit) => [
    t('dates.minutes', { count: k.minutes }),
    k.custom ? '' : t(costKey(k.budget)),
    k.needs_kitchen ? t('dates.kitchen') : '',
  ].filter(Boolean).join(' · ');
}

export function KitRow({ kit, selected, onOpen, onLike }: { kit: DateKit; selected?: boolean; onOpen: () => void; onLike?: () => void }) {
  const { c } = useTheme();
  const t = useT();
  const line = useKitLine()(kit);
  const tag = kit.is_free ? 'free' : kit.custom || kit.playable ? null : 'pro';
  const label = [kit.title, line, tag === 'free' ? t('dates.free') : tag === 'pro' ? t('dates.proA11y') : '', kit.matched ? t('dates.matchedA11y') : ''].filter(Boolean).join(', ');
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: c.surface, borderRadius: radii.card, borderWidth: 1.5, borderColor: selected ? c.primary : c.border, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, marginBottom: spacing.sm }}>
      <PressableScale onPress={onOpen} accessibilityLabel={label} accessibilityState={{ selected: !!selected }} containerStyle={{ flex: 1 }} style={{ minHeight: 56, justifyContent: 'center', gap: spacing.xs }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm }}>
          <Text style={{ flexShrink: 1, fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{kit.title}</Text>
          {tag ? <Tag kind={tag} /> : null}
        </View>
        <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: c.textMuted }}>{line}</Text>
      </PressableScale>
      {kit.matched ? <MochiPair size={34} gap={6} /> : onLike ? <LikeButton title={kit.title} liked={kit.liked === true} onPress={onLike} /> : null}
    </View>
  );
}

export function KitTile({ kit, selected, single, onOpen }: { kit: DateKit; selected?: boolean; single: boolean; onOpen: () => void }) {
  const { c } = useTheme();
  const t = useT();
  const { pastel, icon } = kitLook(kit.slug);
  const minutes = t('dates.minutes', { count: kit.minutes });
  const label = [kit.title, minutes, kit.needs_kitchen ? t('dates.kitchen') : '', kit.playable ? '' : t('dates.proA11y')].filter(Boolean).join(', ');
  return (
    <PressableScale onPress={onOpen} haptic accessibilityLabel={label} accessibilityState={{ selected: !!selected }} containerStyle={{ flexGrow: 1, flexBasis: single ? '100%' : '45%' }} style={{ flexGrow: 1 }}>
      <StickerTile pastel={pastel} style={[{ flexGrow: 1, minHeight: 130, padding: spacing.md, gap: spacing.xs }, selected ? { borderColor: c.primary } : null]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <TileIcon icon={icon} size={24} />
          {kit.playable ? null : <Tag kind="pro" />}
        </View>
        <TileText style={{ fontFamily: fonts.bold, fontSize: 16 }}>{kit.title}</TileText>
        <TileText style={{ fontFamily: fonts.medium, fontSize: 13 }}>{minutes}</TileText>
        {kit.needs_kitchen ? <TileText style={{ fontFamily: fonts.medium, fontSize: 13 }}>{t('dates.kitchen')}</TileText> : null}
      </StickerTile>
    </PressableScale>
  );
}
