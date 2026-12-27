import { useEffect, useState } from 'react';
import { Image, ScrollView, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Body, Button, H1 } from '../../ui';
import { useTheme } from '../../theme/useTheme';
import { fonts, spacing } from '../../theme/tokens';
import { useT } from '../../i18n';
import { memoryError } from '../../lib/memoriesApi';
import { readyPhoto } from '../../lib/photo';
import { supabase } from '../../lib/supabase';
import { useAuth, useMyCouple } from '../../lib/AppProvider';
import { useGameActions } from '../../lib/gamesHooks';
import { uuidv7 } from '../../sync/uuidv7';
import { TwoPane } from '../TwoPane';
import { useCheckedMedia } from '../../lib/useSensitive';
import { SensitiveCover } from '../SensitiveCover';

function huntTime(deadline: string | number | Date) {
  const date = new Date(deadline);
  if (Number.isNaN(date.getTime())) return '';
  // Not today: a time alone would not say which day.
  const day = date.toDateString() === new Date().toDateString() ? {} : { weekday: 'short' as const };
  const options = { ...day, hour: 'numeric' as const, minute: '2-digit' as const };
  try { return new Intl.DateTimeFormat(undefined, options).format(date); }
  catch { return date.toLocaleTimeString(undefined, options); }
}

export function HuntGame({ game, myId, partnerName, wide, onBack }: { game: any; myId: string; partnerName: string|null; wide: boolean; onBack:()=>void }) {
  const t=useT(); const {c}=useTheme(); const pair=useMyCouple(); const auth=useAuth(); const act=useGameActions(); const [photo,setPhoto]=useState<string|null>(null); const [url,setUrl]=useState<string|null>(null); const [error,setError]=useState<unknown>(null); const [busy,setBusy]=useState(false); const [saved,setSaved]=useState(!!game.result?.kept_memory_id);
  const mine=game.turn_user===myId; const state=game.state??{}; const result=game.result??{}; const partner=partnerName?.trim()||null; const name=partner??t('games.partnerThem'); const partnerCap=partner??t('games.partnerTheyCap');
  const media=useCheckedMedia(result.photo_path,url);
  useEffect(()=>{ setError(null); },[game.status]);
  useEffect(()=>{ let alive=true; const path=result.photo_path; if(path) void supabase.storage.from('memories').createSignedUrl(path,900).then(({data,error:e})=>{if(!alive)return;if(e)setError(e);else setUrl(data?.signedUrl??null);}).catch(e=>{if(alive)setError(e);}); return()=>{alive=false;}; },[result.photo_path]);
  const pick=async()=>{setError(null);try{const r=await ImagePicker.launchImageLibraryAsync({mediaTypes:['images'],quality:.82});if(!r.canceled&&r.assets[0])setPhoto(r.assets[0].uri);}catch(e){setError(e);}};
  const camera=async()=>{setError(null);try{const permission=await ImagePicker.requestCameraPermissionsAsync();if(!permission.granted){setError(new Error('HUNT_CAMERA_DENIED'));return;}const r=await ImagePicker.launchCameraAsync({mediaTypes:['images'],quality:.82});if(!r.canceled&&r.assets[0])setPhoto(r.assets[0].uri);}catch(e){setError(e);}};
  const send=async()=>{setError(null);const couple=pair.data?.couple.id;const uid=auth.session?.user.id;if(!photo||!couple||!uid)return;setBusy(true);try{const {bytes,ext,contentType}=await readyPhoto(photo);const path=`${couple}/${uid}/${uuidv7()}.${ext}`;const up=await supabase.storage.from('memories').upload(path,bytes,{contentType,upsert:false});if(up.error)throw up.error;await act.move(game.id,'photo',{path});}catch(e){setError(e);}finally{setBusy(false);}};
  const skip=async()=>{setError(null);setBusy(true);try{await act.move(game.id,'skip',{});}catch(e){setError(e);}finally{setBusy(false);}};
  const keep=async()=>{setError(null);setBusy(true);try{await act.keepHuntPhoto(game.id);setSaved(true);}catch(e){setError(e);}finally{setBusy(false);}};
  if(game.status==='done') return <ScrollView contentContainerStyle={{gap:spacing.md,paddingBottom:spacing.xl}}>
    <H1>{result.expired===true?t('games.huntClosed'):result.skipped===true?t('games.skippedBy',{name:game.turn_user===myId?t('games.you'):partnerCap}):t('games.hunt')}</H1>
    {result.photo_path&&media.state==='covered'?<View style={{minHeight:wide?420:280}}><SensitiveCover size="photo" canShow={media.canShow} onShow={media.show}/></View>:result.photo_path&&media.uri?<Image source={{uri:media.uri}} accessibilityLabel={String(result.prompt??state.prompt??'')} style={{width:'100%',height:wide?420:280,borderRadius:20}} resizeMode="cover"/>:null}
    {result.prompt?<Text style={{fontFamily:fonts.display,fontSize:26,color:c.text}}>{result.prompt}</Text>:null}
    {result.photo_path?<><Body>{result.by===myId?t('games.photoSentByYou'):t('games.photoSentByThem',{name:partnerCap})}</Body><Button title={saved?t('games.savedMemories'):t('games.keepMemories')} disabled={saved||busy||(!!result.photo_path&&media.state!=='clear')} onPress={()=>void keep()}/></>:null}
    <Button title={t('games.back')} variant="ghost" onPress={onBack}/>{error?<Text accessibilityRole="alert" style={{color:c.warning}}>{memoryError(error)}</Text>:null}
  </ScrollView>;
  if(mine) {
    const prompt=<View style={{flex:1,justifyContent:'center',gap:spacing.md}}><H1>{partner?t('games.fromName',{name:partner.toLocaleUpperCase()}):t('games.fromNameUnnamed')}</H1><Text style={{fontFamily:fonts.display,fontSize:28,color:c.text}}>{state.prompt}</Text><Body muted>{t('games.huntUntil',{time:huntTime(state.deadline)})}</Body>{photo?<Image source={{uri:photo}} style={{width:'100%',height:wide?420:220,borderRadius:20}} resizeMode="cover"/>:null}</View>;
    const controls=<View style={{flex:1,justifyContent:'center',gap:spacing.md}}><Button title={t('games.takePhoto')} variant="ghost" onPress={()=>void camera()}/><Button title={t('games.pickPhoto')} variant="ghost" onPress={()=>void pick()}/><Body muted>{partner?t('games.keepAfter',{name:partner}):t('games.keepAfterUnnamed')}</Body><Button title={t('games.sendPhoto')} disabled={!photo||busy} onPress={()=>void send()}/><Button title={t('games.skip')} variant="ghost" disabled={busy} onPress={()=>void skip()}/>{error?<Text accessibilityRole="alert" style={{color:c.warning}}>{error instanceof Error&&error.message==='HUNT_CAMERA_DENIED'?t('games.cameraDenied'):memoryError(error)}</Text>:null}</View>;
    return wide?<TwoPane left={prompt} right={controls} showRight/>:<ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{flexGrow:1,justifyContent:'center',gap:spacing.md,paddingBottom:spacing.xl}}>{prompt}{controls}</ScrollView>;
  }
  return <View style={{flex:1,justifyContent:'center',gap:spacing.md}}><H1>{partner?t('games.huntWaiting',{name:partner,time:huntTime(state.deadline)}):t('games.huntWaitingUnnamed',{time:huntTime(state.deadline)})}</H1><Button title={t('games.back')} variant="ghost" onPress={onBack}/></View>;
}
