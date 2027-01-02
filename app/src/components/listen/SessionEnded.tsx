import { useLayoutEffect, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Heart } from 'lucide-react-native';
import { Body, Button, Card, H1 } from '../../ui';
import { useTheme } from '../../theme/useTheme';
import { fonts, spacing } from '../../theme/tokens';
import { useT } from '../../i18n';
import { friendlyError } from '../../lib/errors';
import { saveListen } from '../../lib/listenApi';
import type { ListenEnded } from '../../lib/listen';
import { useProGate } from '../ProMomentSheet';
import { ProChip } from '../ProBits';

export function SessionEnded({ summary, queueRemaining, onBack }: { summary: ListenEnded; queueRemaining: number; onBack: () => void }) {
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
  const durationMs = Date.parse(summary.ended_at) - Date.parse(summary.started_at);
  const duration = Number.isFinite(durationMs) ? Math.max(0, Math.round(durationMs / 60_000)) : 0;
  const heartCount = played.reduce((count, play) => count + (play.hearts ?? 0), 0);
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
  return <View style={{ flex: 1 }}>
    <ScrollView contentContainerStyle={{ gap: spacing.md, paddingBottom: spacing.xl }}>
      <H1>{t('listen.endTitle')}</H1>
      <Body muted>{t('listen.endDuration', { together: t('listen.endTogether', { count: duration }), count: played.length })}</Body>
      {played.length > 0 ? (
        <Card quiet style={{ gap: spacing.md }}>
          <View style={{ alignSelf: 'flex-start' }}><ProChip label={t('games.pro')} /></View>
          <Text style={{ color: c.text, fontFamily: fonts.bold, fontSize: 19 }}>{t('listen.endSaveTitle')}</Text>
          <Body muted>{t('listen.endSaveDetails', { count: played.length })}</Body>
          {heartCount > 0 ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md, borderRadius: spacing.xl, backgroundColor: c.blushTint }}>
              <Heart size={24} color={c.primary} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ color: c.onBlush, fontFamily: fonts.bold, fontSize: 15 }}>{t('listen.endHearted', { count: heartCount })}</Text>
                <Text style={{ color: c.onBlush, fontFamily: fonts.medium, fontSize: 13 }}>{played.filter((play) => (play.hearts ?? 0) > 0).map((play) => play.title).slice(0, 2).join(', ')}</Text>
              </View>
            </View>
          ) : null}
          {error ? <Text accessibilityRole="alert" style={{ color: c.warning }}>{error}</Text> : null}
        </Card>
      ) : <Body muted>{t('listen.noPlays')}</Body>}
      <Card quiet style={{ gap: spacing.xs }}>
        <Text style={{ color: c.text, fontFamily: fonts.bold, fontSize: 17 }}>{t('listen.endQueueTitle')}</Text>
        <Body muted>{t('listen.endQueueRemaining', { count: queueRemaining })}</Body>
      </Card>
    </ScrollView>
    <View style={{ gap: spacing.sm, paddingTop: spacing.sm }}>
      {played.length > 0 ? <Button title={saved ? t('listen.savedSoundtrack') : saving ? t('listen.saving') : t('listen.endSaveButton')} disabled={saved || saving} onPress={() => void save()} /> : null}
      <Button title={t('listen.done')} variant="ghost" onPress={onBack} />
    </View>
    {gate.sheet}
  </View>;
}
