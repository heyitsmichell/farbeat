import { useEffect, useRef, useState } from 'react';
import { Keyboard, Platform, ScrollView, type ScrollViewInstance, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { Body, Button } from '../../ui';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii, spacing } from '../../theme/tokens';
import { useT } from '../../i18n';
import { checkLadderStep } from '../../lib/games';
import { haptics } from '../../theme/haptics';
import { TwoPane } from '../TwoPane';
import { KeyboardAvoid } from '../KeyboardAvoid';

export function LadderBoard({ start, end, minSteps, onSubmit, onCheckWord, busy, invalidIndex = null, onClearInvalid }: { start: string; end: string; minSteps: number; onSubmit: (chain: string[]) => Promise<void>; onCheckWord?: (word: string) => Promise<boolean>; busy?: boolean; invalidIndex?: number | null; onClearInvalid?: () => void }) {
  const { c } = useTheme(); const t = useT(); const { width } = useWindowDimensions(); const wide = width >= 840; const [chain, setChain] = useState([start]); const [entry, setEntry] = useState(''); const [error, setError] = useState(false); const [unknownRow,setUnknownRow]=useState<number|null>(null); const [checking,setChecking]=useState(false); const checkingRef=useRef(false); const scrollRef=useRef<ScrollViewInstance>(null); const scrollToEnd=()=>scrollRef.current?.scrollToEnd({ animated: true }); useEffect(() => { const sub = Keyboard.addListener('keyboardDidShow', () => scrollRef.current?.scrollToEnd({ animated: true })); return () => sub.remove(); }, []); const chainRef=useRef(chain); const entryRef=useRef(entry); chainRef.current=chain; entryRef.current=entry;
  const complete = chain[chain.length - 1] === end;
  const tileSize = Math.min(44, Math.max(30, 320 / start.length));
  const add = async () => {
    if (checkingRef.current) return;
    if (complete) { setError(false); await onSubmit(chain); return; }
    const chainAtStart=chain; const entryAtStart=entry; const word = entryAtStart.trim().toLowerCase(); setError(false);
    if (!checkLadderStep(chain[chain.length - 1], word)) { setError(true); haptics.gentleFailure(); return; }
    if (word !== end && onCheckWord) {
      checkingRef.current=true; setChecking(true);
      let known=true;
      try { known = await onCheckWord(word); }
      catch { /* The server validates the full chain when it is submitted. */ }
      finally { checkingRef.current=false; setChecking(false); }
      if(chainRef.current!==chainAtStart||entryRef.current!==entryAtStart)return;
      if (!known) { setError(false); setUnknownRow(chain.length); haptics.gentleFailure(); return; }
    }
    const next = [...chain, word]; setChain(next); setEntry(''); setUnknownRow(null); haptics.select();
    if (invalidIndex === next.length - 1) onClearInvalid?.();
    if (word === end) await onSubmit(next);
  };
  const wordRow = (word: string | undefined, index: number, label?: string) => <View key={`${label ?? 'word'}-${index}-${word ?? 'blank'}`} accessible accessibilityLabel={word ? (label ? `${label}: ${word.toUpperCase()}` : word.toUpperCase()) : t('games.nextWord')} style={{ alignItems: 'center', gap: spacing.xs }}>
    {label ? <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: c.textMuted }}>{label}</Text> : null}
    <View style={{ flexDirection: 'row', gap: spacing.xs }}>
      {Array.from({ length: start.length }, (_, i) => <View key={i} style={{ width: tileSize, height: tileSize, borderRadius: radii.sm, borderWidth: 1.5, borderColor: invalidIndex === index || unknownRow===index ? c.warning : c.border, backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontFamily: fonts.bold, fontSize: tileSize * 0.48, color: c.text }}>{word?.[i]?.toUpperCase() ?? ''}</Text></View>)}
    </View>
  </View>;
  const shownChain = complete ? chain.slice(0, -1) : chain;
  const board = <View style={[{ alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingVertical: spacing.md }, wide ? { flex: 1 } : null]}>
    {shownChain.map((word, i) => wordRow(word, i))}
    {!complete ? wordRow(undefined, chain.length) : null}
    {wordRow(end, chain.length - 1, t('games.goal'))}
  </View>;
  const checkAction = <Button title={checking ? t('games.checkingWord') : t('games.checkStep')} onPress={() => void add()} disabled={busy || checking || (!complete && !entry.trim())} />;
  const controls = <View style={[{ gap: spacing.md }, wide ? { flex: 1 } : null]}>
    {!complete ? <TextInput onFocus={scrollToEnd} value={entry} editable={!checking} onChangeText={(v) => { setEntry(v.slice(0, start.length).toLowerCase()); setError(false); setUnknownRow(null); if (invalidIndex === chain.length) onClearInvalid?.(); }} autoCapitalize="none" autoCorrect={false} maxLength={start.length} returnKeyType="done" blurOnSubmit={false} onSubmitEditing={() => { if (entry.trim()) void add(); }} accessibilityLabel={t('games.nextWord')} style={{ width: Math.max(90, start.length * 30), minHeight: 54, borderWidth: 2, borderColor: error ? c.warning : c.border, backgroundColor: c.surface, borderRadius: radii.input, textAlign: 'center', fontFamily: fonts.bold, fontSize: 22, letterSpacing: 3, color: c.text }} /> : null}
    {error ? <Body muted>{t('games.invalidStep')}</Body> : null}
    {invalidIndex != null || unknownRow != null ? <Body muted>{t('games.unknownWord')}</Body> : null}
    <Body muted>{t('games.stepsSoFar', { count: chain.length - 1, min: minSteps })}</Body>
    <View style={{ flexDirection: 'row', gap: spacing.sm }}>
      <View style={{ flex: 1 }}><Button variant="ghost" title={t('games.undoStep')} onPress={() => { if (chain.length > 1) { if (invalidIndex === chain.length - 1) onClearInvalid?.(); setChain(chain.slice(0, -1)); setError(false); setUnknownRow(null); } }} disabled={chain.length <= 1 || busy || checking} /></View>
      <View style={{ flex: 1 }}><Button variant="ghost" title={t('games.startOver')} onPress={() => { setChain([start]); setEntry(''); setError(false); setUnknownRow(null); onClearInvalid?.(); }} disabled={busy || checking} /></View>
    </View>
  </View>;
  // Phone: the board grows with every step, so board and controls scroll together and stay above the keyboard (QA-P2-18).
  return wide
    ? <TwoPane left={board} right={<View style={{ flex: 1 }}>{controls}{checkAction}</View>} showRight />
    : <KeyboardAvoid style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <View style={{ flex: 1 }}>
        <ScrollView ref={scrollRef} style={{ flex: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: spacing.md, paddingBottom: spacing.xl }}>{board}{controls}</ScrollView>
        <View style={{ paddingTop: spacing.sm }}>{checkAction}</View>
      </View>
    </KeyboardAvoid>;
}
