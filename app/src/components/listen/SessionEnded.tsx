import { useLayoutEffect, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Body, Button, Card, H1 } from '../../ui';
import { useTheme } from '../../theme/useTheme';
import { fonts, spacing } from '../../theme/tokens';
import { useT } from '../../i18n';
import { friendlyError } from '../../lib/errors';
import { saveListen } from '../../lib/listenApi';
import type { ListenEnded } from '../../lib/listen';
import { useProGate } from '../ProMomentSheet';

export function SessionEnded({ summary, onBack }: { summary: ListenEnded; onBack: () => void }) {
  const t = useT(); const { c } = useTheme(); const gate = useProGate();
  const [saving, setSaving] = useState(false); const [saved, setSaved] = useState(false); const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);
  useLayoutEffect(() => {
    requestRef.current += 1;
    setSaving(false);
    setSaved(false);
    setError(null);
  }, [summary.session_id]);
  const played = summary.plays.filter((play) => play.outcome === 'played');
  const save = async () => {
    if (!gate.check('listen_save')) return;
    const request = ++requestRef.current;
    const sessionId = summary.session_id;
    setSaving(true); setError(null);
    try {
      await saveListen(sessionId);
      if (request === requestRef.current) setSaved(true);
    } catch (reason) {
      if (request === requestRef.current && !gate.handleError(reason)) setError(friendlyError(reason));
    } finally {
      if (request === requestRef.current) setSaving(false);
    }
  };
  return <ScrollView contentContainerStyle={{ gap: spacing.md, paddingBottom: spacing.xl }}>
    <H1>{t('listen.endTitle')}</H1>
    <Body>{t('listen.queueCount', { count: played.length })}</Body>
    {played.map((play, index) => <Card key={`${play.video_id}-${index}`} quiet style={{ marginBottom: 0 }}><Text style={{ color: c.text, fontFamily: fonts.bold, fontSize: 16 }}>{play.title}</Text>{play.note ? <Body muted>{t('listen.noteQuote', { note: play.note })}</Body> : null}</Card>)}
    {!played.length ? <Body muted>{t('listen.noPlays')}</Body> : null}
    {played.length > 0 ? <Button title={saved ? t('listen.savedSoundtrack') : saving ? t('listen.saving') : t('listen.saveSoundtrack')} disabled={saved || saving} onPress={() => void save()} /> : null}
    {played.length > 0 && error ? <Text accessibilityRole="alert" style={{ color: c.warning }}>{error}</Text> : null}
    <Button title={t('listen.backTogether')} variant="ghost" onPress={onBack} />
    {gate.sheet}
  </ScrollView>;
}
