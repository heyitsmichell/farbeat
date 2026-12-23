import { useEffect, useRef, useState } from 'react';
import { Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { BackRow } from '../../../src/components/PlaceholderScreen';
import { useProGate } from '../../../src/components/ProMomentSheet';
import { useGameActions, useGamePrompts, useGames } from '../../../src/lib/gamesHooks';
import { getGames } from '../../../src/lib/gamesApi';
import { isHuntPromptTooShort, notEnoughHistoryTotal, oneLine, type GameKind } from '../../../src/lib/games';
import { friendlyError, errorCode } from '../../../src/lib/errors';
import { Body, Button, H1, PressableScale, Screen } from '../../../src/ui';
import { useTheme } from '../../../src/theme/useTheme';
import { fonts, radii, spacing } from '../../../src/theme/tokens';
import { useT } from '../../../src/i18n';
import { useMyCouple } from '../../../src/lib/AppProvider';
import { KeyboardAvoid } from '../../../src/components/KeyboardAvoid';

function timeInZone(date:Date,zone:string){try{return new Intl.DateTimeFormat(undefined,{timeZone:zone,hour:'numeric',minute:'2-digit'}).format(date);}catch{return date.toLocaleTimeString();}}

export default function NewGame() {
  const t=useT(); const {c}=useTheme(); const router=useRouter(); const {kind}=useLocalSearchParams<{kind:string}>(); const gate=useProGate(); const actions=useGameActions(); const pair=useMyCouple();
  const once=useRef(false); const mounted=useRef(true); const [error,setError]=useState<unknown>(null); const [total,setTotal]=useState(0); const [mode,setMode]=useState<'us'|'any'>('us'); const [secret,setSecret]=useState(''); const [custom,setCustom]=useState(''); const [line,setLine]=useState(''); const [selected,setSelected]=useState<string|null>(null); const [hours,setHours]=useState(3); const [tooShort,setTooShort]=useState(false); const games=useGames(); const prompts=useGamePrompts(kind==='hunt'?'hunt':'twenty');
  const known=['draw_guess','remember','twenty','hunt','story'].includes(kind) && kind!=='ladder';
  const feature=kind==='remember'?'game_remember':kind==='twenty'?'game_twenty':kind==='hunt'?'game_hunt':kind==='story'?'game_story':null;
  useEffect(()=>{ mounted.current=true; return()=>{mounted.current=false;}; },[]);
  const start=async (gameKind:GameKind,args:Record<string,unknown>={})=>{
    setError(null);
    if(feature && !gate.check(feature)) return;
    try { const r=await actions.start(gameKind,undefined,args); if(mounted.current && typeof r.id==='string') router.replace(`/games/${r.id}` as never); }
    catch(e){ if(!mounted.current)return; if(errorCode(e)==='GAME_OPEN') { const open=games.data?.find(g=>g.kind===gameKind&&g.status==='open'); if(open)router.replace(`/games/${open.id}` as never); else void getGames().then(rows=>{if(!mounted.current)return;const found=rows.find(g=>g.kind===gameKind&&g.status==='open');router.replace(found?`/games/${found.id}` as never:'/games' as never);}).catch(setError); return; } if(errorCode(e)==='NOT_ENOUGH_HISTORY')setTotal(notEnoughHistoryTotal((e as {details?:unknown;detail?:unknown}).details??(e as {detail?:unknown}).detail)); if(!gate.handleError(e))setError(e); }
  };
  useEffect(()=>{ if(once.current || (kind!=='draw_guess'&&kind!=='remember'))return; once.current=true; void start(kind as GameKind); },[kind]);
  const back=()=>router.replace('/games' as never); const partner=pair.data?.partner?.display_name??t('games.partnerThem');
  const selectedPrompt=custom.trim()?custom.trim():prompts.data?.find(p=>p.id===selected)?.body.replace(/^./,first=>first.toLocaleLowerCase())??'';
  if(!known)return <Screen><BackRow/><H1>{t('games.title')}</H1><Button title={t('games.back')} onPress={back}/></Screen>;
  const input=(value:string,onChangeText:(s:string)=>void,placeholder:string,max:number)=> <TextInput value={value} onChangeText={v=>onChangeText(oneLine(v))} submitBehavior="blurAndSubmit" returnKeyType="done" placeholder={placeholder} placeholderTextColor={c.textMuted} maxLength={max} multiline style={{ minHeight:52,borderWidth:1.5,borderColor:c.border,borderRadius:radii.input,backgroundColor:c.surface,padding:spacing.md,color:c.text,fontFamily:fonts.medium }} />;
  return <Screen><BackRow/><KeyboardAvoid style={{flex:1}} behavior={Platform.OS==='ios'?'padding':undefined}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{gap:spacing.md,paddingBottom:spacing.xl}}>
    <H1>{kind==='twenty'?t('games.twenty'):kind==='hunt'?t('games.hunt'):kind==='story'?t('games.story'):kind==='remember'?t('games.newRemember'):t('games.newDraw')}</H1>
    {prompts.error?<Text accessibilityRole="alert" style={{fontFamily:fonts.medium,color:c.warning}}>{friendlyError(prompts.error)}</Text>:null}
    {kind==='twenty'?<>
      <View style={{flexDirection:'row',gap:spacing.sm}}>{(['us','any'] as const).map(v=><Button key={v} title={t(v==='us'?'games.aboutUs':'games.anything')} variant={mode===v?'primary':'ghost'} onPress={()=>setMode(v)}/>)}</View>
      <Body muted>{mode==='us'?t('games.sharedStoryHint'):t('games.ideaPrompt')}</Body>
      {mode==='any'?<View style={{flexDirection:'row',flexWrap:'wrap',gap:spacing.xs}}>{(prompts.data??[]).map(p=><PressableScale key={p.id} onPress={()=>setSecret(oneLine(p.body))} accessibilityRole="button" accessibilityLabel={p.body} style={{padding:spacing.sm,borderRadius:radii.pill,backgroundColor:c.surface,borderWidth:1,borderColor:c.border}}><Text style={{fontFamily:fonts.medium,color:c.text}}>{p.body}</Text></PressableScale>)}</View>:null}
      {input(secret,setSecret,t('games.secretPrompt'),60)}<Body muted>{t('games.secretNote',{name:partner})}</Body><Button title={t('games.start')} disabled={!secret.trim()} onPress={()=>void start('twenty',{secret,mode})}/>
    </>:null}
    {kind==='hunt'?<>
      <View style={{flexDirection:'row',flexWrap:'wrap',gap:spacing.xs}}>{(prompts.data??[]).map(p=><PressableScale key={p.id} onPress={()=>{setSelected(p.id);setCustom('');setTooShort(false);}} accessibilityRole="button" accessibilityState={{selected:selected===p.id}} accessibilityLabel={p.body} style={{padding:spacing.sm,borderRadius:radii.pill,backgroundColor:selected===p.id?c.primary:c.surface,borderWidth:1,borderColor:selected===p.id?c.primary:c.border}}><Text style={{fontFamily:fonts.medium,color:selected===p.id?c.onPrimary:c.text}}>{p.body}</Text></PressableScale>)}</View>
      <Body>{t('games.huntCustom')}</Body>{input(custom,v=>{setCustom(v);setSelected(null);setTooShort(false);},t('games.huntCustom'),120)}
      <View style={{flexDirection:'row',flexWrap:'wrap',gap:spacing.xs}}>{[1,3,6,12,24].map(h=><Button key={h} title={t(h===1?'games.huntOneHour':h===3?'games.huntThreeHours':h===6?'games.huntSixHours':h===12?'games.huntTwelveHours':'games.huntOneDay')} variant={hours===h?'primary':'ghost'} onPress={()=>setHours(h)}/>)}</View>
      {selectedPrompt?<Body muted>{t('games.huntPreviewTheirTime',{prompt:selectedPrompt,time:timeInZone(new Date(Date.now()+hours*3600000),pair.data?.partner?.timezone??'UTC')})}</Body>:null}<Button title={t('games.sendChallenge')} disabled={!selected&&!custom.trim()} onPress={()=>{if(!selected&&isHuntPromptTooShort(custom)){setError(null);setTooShort(true);return;}void start('hunt',{...(selected?{prompt_id:selected}:{custom}),hours});}}/>
      {tooShort?<Text accessibilityRole="alert" style={{fontFamily:fonts.medium,color:c.warning}}>{t('games.huntTooShort')}</Text>:null}
    </>:null}
    {kind==='story'?<><Body muted>{t('games.storyIntro')}</Body>{input(line,setLine,t('games.storyStart'),140)}<Body muted>{t('games.storyCountSpaced',{count:line.length})}</Body><Button title={t('games.start')} disabled={!line.trim()} onPress={()=>void start('story',{line})}/></>:null}
    {(kind==='draw_guess'||kind==='remember')&&!error?<Body muted>{t('games.loading')}</Body>:null}
    {kind==='remember'&&errorCode(error)==='NOT_ENOUGH_HISTORY'?<><H1>{t('games.notEnoughTitle')}</H1><Body>{t('games.notEnoughBody',{total})}</Body><Button title={t('games.sendSong')} variant="ghost" onPress={()=>router.push('/song-send' as never)}/><Button title={t('games.addMemory')} variant="ghost" onPress={()=>router.push('/memories/add' as never)}/><Button title={t('games.writeLetter')} variant="ghost" onPress={()=>router.push('/letters/compose' as never)}/></>:null}
    {error&&errorCode(error)!=='NOT_ENOUGH_HISTORY'?<Text accessibilityRole="alert" style={{fontFamily:fonts.medium,color:c.warning}}>{errorCode(error)==='INVALID_ARGS'?t('games.keepOneLine'):friendlyError(error)}</Text>:null}
    <Button title={t('games.back')} variant="ghost" onPress={back}/>
  </ScrollView></KeyboardAvoid>{gate.sheet}</Screen>;
}
