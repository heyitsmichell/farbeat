import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Image, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { useAuth, useMyCouple } from '../../src/lib/AppProvider';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { useProGate } from '../../src/components/ProMomentSheet';
import { ProChip } from '../../src/components/ProBits';
import { TwoPane } from '../../src/components/TwoPane';
import { friendlyError } from '../../src/lib/errors';
import { listenHistory } from '../../src/lib/listenApi';
import type { ListenHistorySession } from '../../src/lib/listen';
import { canUse, FEATURE_COPY } from '../../src/lib/proLogic';
import { Body, Button, Card, H1, LoadingSkeleton, PressableScale, Screen } from '../../src/ui';
import { useT } from '../../src/i18n';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii, spacing } from '../../src/theme/tokens';

const PAGE_SIZE = 20;

function historyDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

export default function ListenHistory() {
  const { c } = useTheme();
  const t = useT();
  const { width } = useWindowDimensions();
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const gate = useProGate();
  const partnerName = pair?.partner?.display_name?.trim() || null;
  const partnerId = pair?.partner?.id ?? null;
  const myId = session?.user.id ?? '';
  const coupleId = pair?.couple.id ?? null;
  const coupleStatus = pair?.couple.status ?? null;
  const [sessions, setSessions] = useState<ListenHistorySession[]>([]);
  const [access, setAccess] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);
  const activeRequestRef = useRef<number | null>(null);
  const requestIdRef = useRef(0);
  const requestGenerationRef = useRef(0);
  const accessRef = useRef<boolean | null>(null);
  const firstPageLoadedRef = useRef(false);
  const requestContextRef = useRef({ userId: myId, coupleId, coupleStatus });
  const handleProErrorRef = useRef(gate.handleError);
  handleProErrorRef.current = gate.handleError;

  useLayoutEffect(() => {
    if (requestContextRef.current.userId === myId
      && requestContextRef.current.coupleId === coupleId
      && requestContextRef.current.coupleStatus === coupleStatus) return;
    requestContextRef.current = { userId: myId, coupleId, coupleStatus };
    requestGenerationRef.current += 1;
    activeRequestRef.current = null;
    firstPageLoadedRef.current = false;
    setSessions([]);
    setAccess(null);
    setLoading(false);
    setLoadingMore(false);
    setHasMore(false);
    setError(null);
  }, [myId, coupleId, coupleStatus]);

  const loadPage = useCallback(async (cursor?: { before: string; beforeId: string }) => {
    if (activeRequestRef.current !== null) return;
    const requestId = ++requestIdRef.current;
    const requestGeneration = requestGenerationRef.current;
    activeRequestRef.current = requestId;
    if (cursor) setLoadingMore(true);
    else setLoading(true);
    setError(null);
    try {
      const page = await listenHistory({ limit: PAGE_SIZE, before: cursor?.before ?? null, beforeId: cursor?.beforeId ?? null });
      if (requestGeneration !== requestGenerationRef.current) return;
      if (!cursor) firstPageLoadedRef.current = true;
      setSessions((current) => cursor ? [...current, ...page] : page);
      setHasMore(page.length === PAGE_SIZE);
    } catch (reason) {
      if (requestGeneration !== requestGenerationRef.current) return;
      if (handleProErrorRef.current(reason)) {
        setAccess(false);
        setSessions([]);
        firstPageLoadedRef.current = false;
        setHasMore(false);
      }
      else setError(friendlyError(reason));
    } finally {
      if (activeRequestRef.current === requestId) {
        activeRequestRef.current = null;
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, []);

  const allowed = canUse('listen_history', gate.status);
  const activeCouple = coupleStatus === 'active';
  const hasAccess = activeCouple && (!gate.known || allowed);
  const canViewHistory = access === true && hasAccess && !gate.isLoading;
  useEffect(() => {
    if (gate.isLoading) return;
    if (accessRef.current !== hasAccess) {
      accessRef.current = hasAccess;
      requestGenerationRef.current += 1;
      activeRequestRef.current = null;
      setLoading(false);
      setLoadingMore(false);
    }
    if (!hasAccess) {
      if (activeCouple) gate.show('listen_history');
      setAccess(false);
      setSessions([]);
      firstPageLoadedRef.current = false;
      setHasMore(false);
      return;
    }
    setAccess(true);
    if (!firstPageLoadedRef.current) void loadPage();
  }, [myId, coupleId, coupleStatus, activeCouple, hasAccess, gate.isLoading, gate.show, loadPage]);

  const list = (
    <View style={{ gap: spacing.md }}>
      {sessions.map((item) => (
        <View key={item.session_id} style={{ gap: spacing.sm }}>
          {(() => {
            const duration = Math.max(0, Math.round((Date.parse(item.ended_at) - Date.parse(item.started_at)) / 60_000));
            const hearts = item.plays.reduce((count, play) => count + play.hearts, 0);
            const titles = item.plays.slice(0, 3).map((play) => play.title).join(', ');
            const isExpanded = expandedSessionId === item.session_id;
            return <>
              <PressableScale
                onPress={() => setExpandedSessionId(isExpanded ? null : item.session_id)}
                accessibilityRole="button"
                accessibilityLabel={t('listen.history.sessionSummary', { date: historyDate(item.started_at), count: item.plays.length })}
                accessibilityState={{ selected: isExpanded }}
                style={{ borderRadius: radii.card }}
              >
                <Card quiet style={{ marginBottom: 0, gap: spacing.xs }}>
                  <Text style={{ fontFamily: fonts.bold, fontSize: 19, color: c.text }}>{historyDate(item.started_at)}</Text>
                  <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.primary }}>
                    {t('listen.history.sessionStats', { minutes: duration, count: item.plays.length })}{hearts > 0 ? ` · ${t('listen.history.heartCount', { count: hearts })}` : ''}
                  </Text>
                  <Body muted>{titles ? `${titles}${item.plays.length > 3 ? '…' : ''}` : t('listen.history.noSongsPlayed')}</Body>
                </Card>
              </PressableScale>
              {isExpanded ? (
                <View style={{ gap: spacing.sm }}>
                  {item.plays.map((play, index) => {
                    const pickedBy = play.added_by === myId
                      ? t('listen.history.yourPick')
                      : partnerId && play.added_by === partnerId
                        ? partnerName ? t('listen.history.partnerPickNamed', { name: partnerName }) : t('listen.history.partnerPickUnnamed')
                        : t('listen.history.unknownPick');
                    return <View key={`${item.session_id}-${play.video_id}-${index}`} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.sm, borderRadius: radii.card, backgroundColor: c.surface }}>
                      {play.thumb
                        ? <Image source={{ uri: play.thumb }} accessibilityLabel={t('listen.history.thumbnail', { title: play.title })} style={{ width: 52, height: 52, borderRadius: radii.md }} />
                        : <View style={{ width: 52, height: 52, borderRadius: radii.md, backgroundColor: c.glow }} />}
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{play.title}</Text>
                        <Body muted>{pickedBy}</Body>
                        {play.note ? <Body>{play.note}</Body> : null}
                      </View>
                      {play.hearts > 0 ? <Body muted>{t('listen.history.heartCount', { count: play.hearts })}</Body> : null}
                    </View>;
                  })}
                </View>
              ) : null}
            </>;
          })()}
        </View>
      ))}
      {hasMore ? (
        <Button
          title={loadingMore ? t('listen.history.loadingMore') : t('listen.history.loadMore')}
          variant="ghost"
          onPress={() => {
            const last = sessions[sessions.length - 1];
            if (last?.ended_at) void loadPage({ before: last.ended_at, beforeId: last.session_id });
          }}
          disabled={loadingMore || loading}
        />
      ) : null}
    </View>
  );

  const intro = (
    <View style={{ gap: spacing.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm }}>
        <H1 style={{ marginBottom: 0 }}>{t('listen.history.title')}</H1>
        <ProChip label={t('games.pro')} />
      </View>
      {activeCouple && access === false ? (
        // What stays on the page once the Pro sheet is closed, with a way back to it.
        <View style={{ gap: spacing.sm }}>
          <Body muted>{FEATURE_COPY.listen_history.title('')}</Body>
          <Button title="See Farbeat Pro" variant="ghost" onPress={() => gate.show('listen_history')} />
        </View>
      ) : <Body muted>{t('listen.history.sessionHint')}</Body>}
      {error ? <Body style={{ color: c.warning }}>{error}</Body> : null}
      {(gate.isLoading || loading) && !sessions.length ? <LoadingSkeleton rows={3} /> : null}
      {!loading && canViewHistory && !sessions.length && !error ? <Body muted>{t('listen.history.empty')}</Body> : null}
      {error && !sessions.length ? <Button title={t('listen.history.retry')} variant="ghost" onPress={() => void loadPage()} disabled={loading} /> : null}
    </View>
  );

  return (
    <Screen>
      <BackRow />
      {width >= 840 ? (
        <TwoPane
          left={intro}
          right={<ScrollView contentContainerStyle={{ gap: spacing.md, paddingBottom: spacing.xl }}>{canViewHistory ? list : null}</ScrollView>}
          showRight
        />
      ) : (
        <ScrollView contentContainerStyle={{ gap: spacing.md, paddingBottom: spacing.xl }}>
          {intro}
          {canViewHistory ? list : null}
        </ScrollView>
      )}
      {gate.sheet}
    </Screen>
  );
}
