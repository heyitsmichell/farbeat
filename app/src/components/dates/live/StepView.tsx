// The live step in its three shapes: phone, unfolded (step list beside the card) and half-open tabletop.
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { H1, IconButton, Screen } from '../../../ui';
import { CloseIcon } from '../../icons';
import { TwoPane } from '../../TwoPane';
import { useT } from '../../../i18n';
import { movedByPartner, MOVED_MS, whoGoesFirst, type LiveSession, type Presence } from '../../../lib/dateLive';
import { useFold } from '../../../lib/useFold';
import { useWindowClass } from '../../../lib/windowClass';
import { useTheme } from '../../../theme/useTheme';
import { fonts, spacing } from '../../../theme/tokens';
import { PresenceChip, StepBar, StepList } from './Bits';
import { FeatureButton, MovedToast, StepBody, StepCard, StepFooter, StepTitle, TimerControls, TimerDigits, useTimer } from './StepParts';

const MIN_HINGE = 24;

export function StepView({ session, myId, partnerId, name, presence, error, onStep, onTimer, onOpen, onClose }: {
  session: LiveSession; myId: string; partnerId: string | null; name: string | null; presence: Presence; error: string | null;
  onStep: (from: number, to: number) => void; onTimer: (step: number, a: 'start' | 'pause' | 'reset') => void;
  onOpen: (route: string) => void; onClose: () => void;
}) {
  const { c } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const fold = useFold();
  const { cls } = useWindowClass();
  const timer = useTimer(session);
  const n = session.step;
  const count = session.step_count;
  const step = session.steps[n - 1];

  const prev = useRef<number | null>(null);
  const [movedTo, setMovedTo] = useState<number | null>(null);
  useEffect(() => {
    const to = movedByPartner(prev.current, session, myId);
    const changed = prev.current !== session.step;
    prev.current = session.step;
    if (!changed) return;
    setMovedTo(to);
    if (to != null) AccessibilityInfo.announceForAccessibility(name ? t('datesLive.movedName', { name, step: to }) : t('datesLive.movedThey', { step: to }));
  }, [session, myId, name, t]);
  useEffect(() => {
    if (movedTo == null) return;
    const timeout = setTimeout(() => setMovedTo(null), MOVED_MS);
    return () => clearTimeout(timeout);
  }, [movedTo]);

  if (!step) return null;
  const moved = movedTo == null ? null : name ? t('datesLive.movedName', { name, step: movedTo }) : t('datesLive.movedThey', { step: movedTo });
  // Only where the words are about taking turns aloud.
  const who = step.kind === 'question' || step.kind === 'timer' ? whoGoesFirst(step.first, myId, partnerId) : null;
  const firstLine = who === 'me' ? t('datesLive.youFirst') : who === 'partner' ? (name ? t('datesLive.firstName', { name }) : t('datesLive.firstThey')) : null;
  const away = presence === 'away';
  const offline = presence === 'offline';
  const note = offline ? t('datesLive.offlineNote') : away ? (name ? t('datesLive.carryOnName', { name }) : t('datesLive.carryOnThey')) : null;

  const header = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
      <IconButton icon={CloseIcon} label={t('datesLive.close')} onPress={onClose} />
      <PresenceChip presence={presence} name={name} />
    </View>
  );
  const footer = (
    <StepFooter nextTitle={n < count ? session.steps[n]?.title ?? null : null} canBack={n > 1} error={error}
      onNext={() => onStep(n, n + 1)} onBack={() => onStep(n, n - 1)} />
  );
  const card = (
    <StepCard step={step} firstLine={firstLine} timer={timer} note={note} moved={moved} partnerAway={away} offline={offline}
      onTimer={(a) => onTimer(n, a)} onOpen={onOpen} />
  );

  const hinge = fold.tabletop ? fold.state?.bounds : null;
  if (hinge) {
    // Top half is for looking, bottom half for touching; nothing sits on the fold.
    return (
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        <ScrollView style={{ height: hinge.y, flexGrow: 0 }} contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', gap: spacing.md, paddingHorizontal: spacing.xl, paddingTop: insets.top + spacing.sm, paddingBottom: spacing.sm }}>
          {header}
          <Text maxFontSizeMultiplier={1.4} style={{ fontFamily: fonts.bold, fontSize: 20, color: c.link, textAlign: 'center' }}>{t('datesLive.stepOf', { step: n, count })}</Text>
          <StepTitle>{step.title}</StepTitle>
          {step.kind === 'timer' ? <TimerDigits timer={timer} size={140} /> : null}
          {moved ? <MovedToast text={moved} /> : null}
        </ScrollView>
        <View style={{ height: Math.max(MIN_HINGE, hinge.height) }} />
        <View style={{ flex: 1, paddingHorizontal: spacing.xl, paddingBottom: insets.bottom + spacing.sm, width: '100%', maxWidth: 520, alignSelf: 'center' }}>
          <ScrollView key={n} style={{ flex: 1 }} contentContainerStyle={{ gap: spacing.md }}>
            <StepBody step={step} />
            {firstLine ? <Text style={{ fontFamily: fonts.semibold, fontSize: 16, color: c.textMuted, textAlign: 'center' }}>{firstLine}</Text> : null}
            {step.kind === 'timer' ? <TimerControls timer={timer} offline={offline} onTimer={(a) => onTimer(n, a)} /> : null}
            {step.kind === 'feature' ? <FeatureButton step={step} onOpen={onOpen} /> : null}
            {note ? <Text style={{ fontFamily: fonts.medium, fontSize: 14, color: c.textMuted, textAlign: 'center' }}>{note}</Text> : null}
          </ScrollView>
          {footer}
        </View>
      </View>
    );
  }

  const scroll = <ScrollView key={n} style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1 }}>{card}</ScrollView>;
  if (cls === 'expanded') {
    return (
      <Screen wide>
        <TwoPane showRight
          left={(
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: spacing.lg }}>
              {header}
              <H1 style={{ marginBottom: 0 }}>{session.title}</H1>
              <StepList titles={session.steps.map((s) => s.title)} step={n} />
            </ScrollView>
          )}
          right={<View style={{ flex: 1, width: '100%', maxWidth: 440, alignSelf: 'center' }}>{scroll}{footer}</View>}
        />
      </Screen>
    );
  }
  return (
    <Screen>
      <View style={{ gap: spacing.md, marginBottom: spacing.md }}>
        {header}
        <StepBar step={n} count={count} />
      </View>
      {scroll}
      {footer}
    </Screen>
  );
}
