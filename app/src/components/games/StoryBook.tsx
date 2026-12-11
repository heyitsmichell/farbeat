import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { Body, Button, H1 } from '../../ui';
import { initialOf, storyPages, type StoryLine } from '../../lib/twentyStory';
import { useT } from '../../i18n';
import { fonts, radii, spacing } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';

export function StoryBook({ lines, myId, myName, partnerName, wide }: { lines: StoryLine[]; myId: string; myName: string | null; partnerName: string | null; wide: boolean }) {
  const { c } = useTheme();
  const t = useT();
  const [page, setPage] = useState(0);
  const pages = useMemo(() => storyPages(lines, wide ? 8 : 4), [lines, wide]);
  const pageCount = Math.max(1, pages.length);
  const pageIndex = Math.min(page, pageCount - 1);
  const current = pages[pageIndex] ?? [];
  const lastPage = pageIndex === pageCount - 1;
  const firstName = myName?.trim() || null;
  const otherName = partnerName?.trim() || null;

  const renderLine = (line: StoryLine, index: number) => {
    const mine = line.user_id === myId;
    const name = mine ? t('story.you') : otherName ?? t('story.partner');
    const initial = initialOf(mine ? firstName : otherName);
    return (
      <View
        key={`${line.created_at}-${index}`}
        accessible
        accessibilityLabel={t('story.lineAccessibility', { name, text: line.text })}
        style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, padding: spacing.md, borderRadius: radii.card, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface }}
      >
        <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: c.glow, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: c.link, fontFamily: fonts.bold, fontSize: 14 }}>{initial}</Text>
        </View>
        <Text style={{ flex: 1, color: c.text, fontFamily: fonts.display, fontSize: 18, lineHeight: 25 }}>{line.text}</Text>
      </View>
    );
  };

  const content = wide
    ? (
      current.length > 4
        ? <View style={{ flexDirection: 'row', gap: spacing.md }}>
          <View style={{ flex: 1, gap: spacing.sm }}>{current.slice(0, Math.ceil(current.length / 2)).map(renderLine)}</View>
          <View style={{ flex: 1, gap: spacing.sm }}>{current.slice(Math.ceil(current.length / 2)).map(renderLine)}</View>
        </View>
        : <View style={{ gap: spacing.sm }}>{current.map(renderLine)}</View>
    )
    : <View style={{ gap: spacing.sm }}>{current.map(renderLine)}</View>;

  return (
    <View style={{ flex: pageCount > 1 ? 1 : undefined, gap: spacing.md }}>
      <H1>{t('story.theEnd')}</H1>
      {content}
      {lastPage ? <Body muted>{t('story.lineCount', { count: lines.length })}</Body> : null}
      {pageCount > 1 ? (
        <>
          <View accessible accessibilityLabel={t('story.pageOf', { page: pageIndex + 1, count: pageCount })} style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: spacing.xs, paddingVertical: spacing.xs }}>
            {Array.from({ length: pageCount }, (_, index) => (
              <View key={index} style={{ width: 18, height: 6, borderRadius: 3, backgroundColor: index === pageIndex ? c.primary : c.border }} />
            ))}
          </View>
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            <View style={{ flex: 1 }}>
              <Button title={t('story.previousPage')} variant="ghost" onPress={() => setPage((value) => Math.max(0, value - 1))} disabled={pageIndex === 0} />
            </View>
            <View style={{ flex: 1 }}>
              <Button title={t('story.nextPage')} variant="ghost" onPress={() => setPage((value) => Math.min(pageCount - 1, value + 1))} disabled={lastPage} />
            </View>
          </View>
        </>
      ) : null}
    </View>
  );
}
