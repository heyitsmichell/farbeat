import { useEffect, useReducer } from 'react';
import { Linking, Platform, ScrollView, Share, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useT } from '../../src/i18n';
import { Screen } from '../../src/ui';
import { AuthBody, AuthTitle, BackButton, NoteCard } from '../../src/components/AuthBits';
import { PrimaryPill, SecondaryPill, TextLink } from '../../src/components/AuthButtons';
import { useMyCouple } from '../../src/lib/AppProvider';
import { EXPORT_COPY, cancelDataExport, exportReducer, formatExpiry, latestReadyExport, requestDataExport } from '../../src/lib/accountApi';

export default function DataExport() {
  const t = useT();
  const router = useRouter();
  const { data: pair } = useMyCouple();
  const partner = pair?.partner?.display_name ?? t('settings.dataExport.partnerFallback');
  const [s, dispatch] = useReducer(exportReducer, { kind: 'idle' });
  // A file from the last 7 days is shown straight away instead of asking for a new one (R10-AND-02).
  useEffect(() => {
    let live = true;
    void latestReadyExport().then((r) => { if (live && r) dispatch({ type: 'existing', url: r.url, expiresAt: r.expiresAt }); }).catch(() => undefined);
    return () => { live = false; };
  }, []);

  const request = async () => {
    dispatch({ type: 'reset' });
    dispatch({ type: 'request' });
    const r = await requestDataExport();
    if ('error' in r) {
      dispatch({ type: 'fail', message: r.error });
      const existing = await latestReadyExport().catch(() => null);
      if (existing) dispatch({ type: 'existing', url: existing.url, expiresAt: existing.expiresAt });
    } else dispatch({ type: 'done', url: r.url, expiresAt: r.expiresAt });
  };
  const cancel = async () => {
    dispatch({ type: 'cancel' });
    try { await cancelDataExport(); } catch { /* the request was already finished or gone */ }
  };
  const save = async (url: string) => {
    // iOS shares `url`, Android shares `message`; passing both made iOS show "2 Links" (R10-iOS-01).
    try { await Share.share(Platform.OS === 'ios' ? { url } : { message: url }); } catch { await Linking.openURL(url).catch(() => undefined); }
  };
  const back = () => (router.canGoBack() ? router.back() : router.replace('/settings' as never));

  return (
    <Screen style={{ paddingHorizontal: 24 }}>
      <BackButton onPress={back} />
      <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', gap: 14, paddingVertical: 12 }}>
        <AuthTitle>{s.kind === 'ready' ? t('settings.dataExport.titleReady') : t('settings.dataExport.title')}</AuthTitle>
        {s.kind === 'ready' ? (
          <>
            <AuthBody>{t('settings.dataExport.linkUntil', { date: formatExpiry(s.expiresAt) })}</AuthBody>
            <View><PrimaryPill title={t('settings.dataExport.saveShare')} onPress={() => save(s.url)} /></View>
            <View style={{ alignItems: 'center' }}><TextLink label={t('common.done')} onPress={back} /></View>
          </>
        ) : (
          <>
            <AuthBody>{t('settings.dataExport.intro')}</AuthBody>
            <NoteCard tint="butterTint" title={t('settings.dataExport.includedTitle')}>
              {t('settings.dataExport.included')}
            </NoteCard>
            <NoteCard tint="lavenderTint" title={t('settings.dataExport.notIncludedTitle')}>
              {t('settings.dataExport.notIncluded', { partner })}
            </NoteCard>
            {s.kind === 'requesting' ? <AuthBody>{EXPORT_COPY.working}</AuthBody> : null}
            {s.kind === 'failed' ? <AuthBody style={{ color: '#B3261E' }}>{s.message}</AuthBody> : null}
            {s.kind === 'cancelled' ? <AuthBody>{t('settings.dataExport.cancelled')}</AuthBody> : null}
            <View>
              <PrimaryPill title={s.kind === 'requesting' ? t('settings.dataExport.preparing') : s.kind === 'failed' && s.message !== EXPORT_COPY.rateLimited ? t('settings.dataExport.tryAgain') : t('settings.dataExport.request')} onPress={request} disabled={s.kind === 'requesting' || (s.kind === 'failed' && s.message === EXPORT_COPY.rateLimited)} />
            </View>
            {s.kind === 'requesting' ? <View><SecondaryPill title={t('settings.dataExport.cancelRequest')} onPress={cancel} /></View> : null}
          </>
        )}
      </ScrollView>
    </Screen>
  );
}
