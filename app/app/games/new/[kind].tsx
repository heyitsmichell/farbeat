import { useEffect, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { BackRow } from '../../../src/components/PlaceholderScreen';
import { useProGate } from '../../../src/components/ProMomentSheet';
import { useGameActions, useGames } from '../../../src/lib/gamesHooks';
import { getGames } from '../../../src/lib/gamesApi';
import { notEnoughHistoryTotal } from '../../../src/lib/games';
import { friendlyError, errorCode } from '../../../src/lib/errors';
import { Body, Button, H1, Screen } from '../../../src/ui';
import { useTheme } from '../../../src/theme/useTheme';
import { fonts, spacing } from '../../../src/theme/tokens';
import { useT } from '../../../src/i18n';

export default function NewGame() {
  const t = useT(); const { c } = useTheme(); const router = useRouter(); const { kind } = useLocalSearchParams<{ kind: string }>(); const gate = useProGate(); const actions = useGameActions();
  const once = useRef(false); const mounted = useRef(true); const [error, setError] = useState<unknown>(null); const [total, setTotal] = useState(0); const existing = useGames();
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (once.current || (kind !== 'draw_guess' && kind !== 'remember')) return;
    once.current = true;
    if (kind === 'remember' && !gate.check('game_remember')) { once.current = false; return; }
    void actions.start(kind).then((r) => { if (mounted.current && typeof r.id === 'string') router.replace(`/games/${r.id}` as never); }).catch((e) => {
      if (!mounted.current) return;
      if (errorCode(e) === 'GAME_OPEN') { const open = existing.data?.find((g) => g.kind === kind && g.status === 'open'); if (open) router.replace(`/games/${open.id}` as never); else void getGames().then((rows) => { if (!mounted.current) return; const found = rows.find((g) => g.kind === kind && g.status === 'open'); router.replace(found ? `/games/${found.id}` as never : '/games' as never); }).catch((readError) => { if (mounted.current) setError(readError); }); return; }
      if (errorCode(e) === 'NOT_ENOUGH_HISTORY') { setTotal(notEnoughHistoryTotal((e as { details?: unknown; detail?: unknown }).details ?? (e as { detail?: unknown }).detail)); setError(e); return; }
      if (!gate.handleError(e)) setError(e);
    });
  }, [kind, gate, actions, router, existing.data]);
  const back = () => router.replace('/games' as never);
  if (errorCode(error) === 'NOT_ENOUGH_HISTORY') return <Screen><BackRow/><ScrollView contentContainerStyle={{ gap: spacing.md }}><H1>{t('games.notEnoughTitle')}</H1><Body>{t('games.notEnoughBody', { total })}</Body>
    {[[t('games.sendSong'), '/song-send'], [t('games.addMemory'), '/memories/add'], [t('games.writeLetter'), '/letters/compose']].map(([label,path]) => <Button key={path} title={label} variant="ghost" onPress={() => router.push(path as never)} />)}<Button title={t('games.back')} onPress={back}/></ScrollView></Screen>;
  return <Screen><BackRow/><View style={{ flex: 1, justifyContent: 'center', gap: spacing.md }}><H1>{kind === 'remember' ? t('games.newRemember') : t('games.newDraw')}</H1>{error ? <Text accessibilityRole="alert" style={{ fontFamily: fonts.medium, color: c.warning }}>{friendlyError(error)}</Text> : <Body muted>{t('games.loading')}</Body>}<Button title={t('games.back')} variant="ghost" onPress={back}/></View>{gate.sheet}</Screen>;
}
