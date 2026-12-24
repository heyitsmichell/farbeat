// Date nights on the visit ideas page: the pills under an idea, and the link rows in its sheet.
import { Text, View } from 'react-native';
import { CalendarHeart, ChevronRight, ListTodo, type LucideIcon } from 'lucide-react-native';
import { useT } from '../../i18n';
import type { VisitItem } from '../../lib/visitApi';
import { useProStatus } from '../../lib/pro';
import { Button, PressableScale } from '../../ui';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii, spacing } from '../../theme/tokens';
import { Tag } from './KitCards';

export function IdeaPills({ item }: { item: VisitItem }) {
  const { c } = useTheme();
  const t = useT();
  const pills: [string, LucideIcon][] = [
    ...(item.kit_id && item.kit_title ? [[item.kit_title, CalendarHeart] as [string, LucideIcon]] : []),
    ...(item.wish_id ? [[t('ideaLinks.bucketPill'), ListTodo] as [string, LucideIcon]] : []),
  ];
  if (!pills.length) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.xs }}>
      {pills.map(([label, Icon]) => (
        <View key={label} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, backgroundColor: c.blushTint, borderRadius: radii.pill, paddingHorizontal: spacing.md, minHeight: 28 }}>
          <Icon size={14} color={c.onBlush} />
          <Text style={{ flexShrink: 1, fontFamily: fonts.bold, fontSize: 12, color: c.onBlush }}>{label}</Text>
        </View>
      ))}
    </View>
  );
}

/** Linking is Pro; removing a link is free. */
export function IdeaLinkRows({ item, busy, onLink, onUnlink }: { item: VisitItem; busy: boolean; onLink: (kind: 'wish' | 'date') => void; onUnlink: (kind: 'wish' | 'date') => void }) {
  const { c } = useTheme();
  const t = useT();
  const { known, pro } = useProStatus();
  const locked = known && !pro;
  const row = (kind: 'wish' | 'date') => {
    const linked = kind === 'wish' ? item.wish_id : item.kit_id;
    const name = kind === 'wish' ? item.wish_title : item.kit_title;
    if (linked) {
      return (
        <View key={kind}>
          {name ? <Text style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.textMuted, textAlign: 'center' }}>{name}</Text> : null}
          <Button title={t(kind === 'wish' ? 'ideaLinks.unlinkWish' : 'ideaLinks.unlinkDate')} variant="ghost" disabled={busy} onPress={() => onUnlink(kind)} />
        </View>
      );
    }
    const Icon = kind === 'wish' ? ListTodo : CalendarHeart;
    const label = t(kind === 'wish' ? 'ideaLinks.wish' : 'ideaLinks.date');
    return (
      <PressableScale key={kind} onPress={() => onLink(kind)} disabled={busy} accessibilityLabel={locked ? `${label}, ${t('dates.proA11y')}` : label}
        style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingHorizontal: spacing.lg, borderRadius: radii.card, borderWidth: 1.5, borderColor: c.border }}>
        <Icon size={22} color={c.text} />
        <Text style={{ flex: 1, fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{label}</Text>
        {locked ? <Tag kind="pro" /> : null}
        <ChevronRight size={18} color={c.text} />
      </PressableScale>
    );
  };
  return <>{row('wish')}{row('date')}</>;
}
