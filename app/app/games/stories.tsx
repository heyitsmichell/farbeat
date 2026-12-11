import { useEffect } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { ProChip } from '../../src/components/ProBits';
import { Body, H1, PressableScale, Screen } from '../../src/ui';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, spacing } from '../../src/theme/tokens';
import { useT } from '../../src/i18n';
import { useGameStories } from '../../src/lib/gamesHooks';
import { friendlyError } from '../../src/lib/errors';
import { useProGate } from '../../src/components/ProMomentSheet';
import { shortDate } from '../../src/lib/proLogic';

export default function Stories(){
  const t=useT();const {c}=useTheme();const router=useRouter();const gate=useProGate();const q=useGameStories(gate.status.pro);
  useEffect(()=>{gate.check('game_story');},[gate.check,gate.status.pro]);
  return <Screen><BackRow/><ScrollView contentContainerStyle={{gap:spacing.md,paddingBottom:spacing.xl}}><View style={{flexDirection:'row',justifyContent:'space-between',alignItems:'center'}}><H1>{t('games.stories')}</H1><ProChip label={t('games.pro')}/></View>
    {q.isError?<Body>{friendlyError(q.error)}</Body>:null}
    {!q.isLoading&&!q.isError&&!q.data?.length?<Body muted>{t('games.storiesEmpty')}</Body>:null}
    {(q.data??[]).map(s=><PressableScale key={s.id} onPress={()=>router.push(`/games/${s.id}` as never)} accessibilityRole="link" accessibilityLabel={`${s.first_line}${/[.!?]$/.test(s.first_line.trim())?" ":". "}${t('games.storyDate',{count:s.lines,date:shortDate(s.finished_at)})}`}><View style={{backgroundColor:c.surface,borderColor:c.border,borderWidth:1,borderRadius:20,padding:spacing.md,gap:spacing.xs}}><Text style={{fontFamily:fonts.display,fontSize:20,color:c.text}}>{s.first_line}</Text><Body muted>{t('games.storyDate',{count:s.lines,date:shortDate(s.finished_at)})}</Body></View></PressableScale>)}
  </ScrollView>{gate.sheet}</Screen>;
}
