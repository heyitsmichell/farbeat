import { useState } from 'react';
import { Text, TextInput, View, useWindowDimensions } from 'react-native';
import { Body, Button } from '../../ui';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii, spacing } from '../../theme/tokens';
import { useT } from '../../i18n';
import { checkLadderStep } from '../../lib/games';
import { haptics } from '../../theme/haptics';
import { TwoPane } from '../TwoPane';

export function LadderBoard({ start, end, minSteps, onSubmit, busy, invalidIndex = null, onClearInvalid }: { start: string; end: string; minSteps: number; onSubmit: (chain: string[]) => Promise<void>; busy?: boolean; invalidIndex?: number | null; onClearInvalid?: () => void }) {
  const { c } = useTheme(); const t = useT(); const { width } = useWindowDimensions(); const wide = width >= 840; const [chain, setChain] = useState([start]); const [entry, setEntry] = useState(''); const [error, setError] = useState(false);
  const complete = chain[chain.length - 1] === end;
  const tileSize = Math.min(44, Math.max(30, 320 / start.length));
  const add = async () => {
    if (complete) { setError(false); await onSubmit(chain); return; }
    const word = entry.trim().toLowerCase(); setError(false);
    if (!checkLadderStep(chain[chain.length - 1], word)) { setError(true); haptics.gentleFailure(); return; }
    const next = [...chain, word]; setChain(next); setEntry(''); haptics.select();
    if (invalidIndex === next.length - 1) onClearInvalid?.();
    if (word === end) await onSubmit(next);
  };
  const wordRow = (word: string | undefined, index: number, label?: string) => <View key={`${label ?? 'word'}-${index}-${word ?? 'blank'}`} accessible accessibilityLabel={word ? (label ? `${label}: ${word.toUpperCase()}` : word.toUpperCase()) : t('games.nextWord')} style={{ alignItems: 'center', gap: spacing.xs }}>
    {label ? <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: c.textMuted }}>{label}</Text> : null}
    <View style={{ flexDirection: 'row', gap: spacing.xs }}>
      {Array.from({ length: start.length }, (_, i) => <View key={i} style={{ width: tileSize, height: tileSize, borderRadius: radii.sm, borderWidth: 1.5, borderColor: invalidIndex === index ? c.warning : c.border, backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontFamily: fonts.bold, fontSize: tileSize * 0.48, color: c.text }}>{word?.[i]?.toUpperCase() ?? ''}</Text></View>)}
    </View>
  </View>;
  const shownChain = complete ? chain.slice(0, -1) : chain;
  const board = <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingVertical: spacing.md }}>
    {shownChain.map((word, i) => wordRow(word, i))}
    {!complete ? wordRow(undefined, chain.length) : null}
    {wordRow(end, chain.length - 1, t('games.goal'))}
  </View>;
  const controls = <View style={{ gap: spacing.md, flex: 1 }}>
    {!complete ? <TextInput value={entry} onChangeText={(v) => { setEntry(v.slice(0, start.length).toLowerCase()); setError(false); if (invalidIndex === chain.length) onClearInvalid?.(); }} autoCapitalize="none" autoCorrect={false} maxLength={start.length} accessibilityLabel={t('games.nextWord')} style={{ width: Math.max(90, start.length * 30), minHeight: 54, borderWidth: 2, borderColor: error ? c.warning : c.border, backgroundColor: c.surface, borderRadius: radii.input, textAlign: 'center', fontFamily: fonts.bold, fontSize: 22, letterSpacing: 3, color: c.text }} /> : null}
    {error ? <Body muted>{t('games.invalidStep')}</Body> : null}
    {invalidIndex != null ? <Body muted>{t('games.unknownWord')}</Body> : null}
    <Body muted>{t('games.stepsSoFar', { count: chain.length - 1, min: minSteps })}</Body>
    <Button title={t('games.checkStep')} onPress={() => void add()} disabled={busy || (!complete && !entry.trim())} />
    <View style={{ flexDirection: 'row', gap: spacing.sm }}>
      <View style={{ flex: 1 }}><Button variant="ghost" title={t('games.undoStep')} onPress={() => { if (chain.length > 1) { if (invalidIndex === chain.length - 1) onClearInvalid?.(); setChain(chain.slice(0, -1)); setError(false); } }} disabled={chain.length <= 1 || busy} /></View>
      <View style={{ flex: 1 }}><Button variant="ghost" title={t('games.startOver')} onPress={() => { setChain([start]); setEntry(''); setError(false); onClearInvalid?.(); }} disabled={busy} /></View>
    </View>
  </View>;
  return wide ? <TwoPane left={board} right={controls} showRight /> : <View style={{ gap: spacing.md }}><View style={{ minHeight: 150 }}>{board}</View>{controls}</View>;
}
