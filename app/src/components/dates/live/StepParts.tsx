// One step: the card (words, timer, feature button) and the Next / Back footer. Used by every window shape.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Text, View } from 'react-native';
import { Lightbulb, ListChecks } from 'lucide-react-native';
import { Button, PressableScale, type AnyIcon } from '../../../ui';
import { EnvelopeIcon, MusicNoteIcon, PencilIcon } from '../../icons';
import { Mochi } from '../../Mochi';
import { useT } from '../../../i18n';
import type { DateStep } from '../../../lib/datesApi';
import { featureRoute, formatTimer, timerView, type LiveSession } from '../../../lib/dateLive';
import { haptics } from '../../../theme/haptics';
import { useTheme } from '../../../theme/useTheme';
import { fonts, radii, spacing } from '../../../theme/tokens';
import { ErrorLine, LinkButton, Mochis } from './Bits';
import { useMochiColours } from '../../../lib/mochiColours';

type Timer = ReturnType<typeof timerView>;

/** The app's own icon where the feature has one. */
const FEATURE_ICON: Record<NonNullable<DateStep['feature']>, AnyIcon> = { draw: PencilIcon, listen: MusicNoteIcon, letter: EnvelopeIcon, bucket: ListChecks, ideas: Lightbulb };

/** Ticks while running. At zero: a gentle haptic and an announcement, no sound, and the step stays. */
export function useTimer(s: LiveSession): Timer {
  const t = useT();
  const [, tick] = useState(0);
  const view = timerView(s, Date.now());
  const timed = s.steps[s.step - 1]?.kind === 'timer';
  const running = timed && view.state === 'running';
  useEffect(() => {
    if (!running) return;
    const i = setInterval(() => tick((n) => n + 1), 250);
    return () => clearInterval(i);
  }, [running]);
  const was = useRef({ step: s.step, state: view.state });
  useEffect(() => {
    if (timed && was.current.step === s.step && was.current.state === 'running' && view.state === 'done') {
      haptics.heartReceive();
      AccessibilityInfo.announceForAccessibility(t('datesLive.timeUp'));
    }
    was.current = { step: s.step, state: view.state };
  }, [s.step, view.state, timed, t]);
  return view;
}

export function TimerDigits({ timer, size }: { timer: Timer; size: number }) {
  const { c } = useTheme();
  const t = useT();
  return (
    <Text accessibilityRole="timer" accessibilityLabel={t('datesLive.timeLeftA11y', { minutes: t('datesLive.minutes', { count: Math.floor(timer.left / 60) }), seconds: t('datesLive.seconds', { count: timer.left % 60 }) })}
      maxFontSizeMultiplier={1.2} adjustsFontSizeToFit numberOfLines={1}
      style={{ alignSelf: 'stretch', textAlign: 'center', fontFamily: fonts.number, fontSize: size, lineHeight: size * 1.15, color: c.text }}>
      {formatTimer(timer.left)}
    </Text>
  );
}

function Pill({ title, onPress, icon }: { title: string; onPress: () => void; icon?: ReactNode }) {
  const { c } = useTheme();
  return (
    <PressableScale onPress={onPress} haptic accessibilityLabel={title} containerStyle={{ alignSelf: 'center' }}
      style={{ minHeight: 52, minWidth: 180, flexDirection: 'row', gap: spacing.sm, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.xl, paddingVertical: spacing.sm, borderRadius: radii.pill, backgroundColor: c.glow, borderWidth: 2, borderColor: c.primary }}>
      {icon}
      <Text maxFontSizeMultiplier={1.6} style={{ flexShrink: 1, fontFamily: fonts.bold, fontSize: 16, color: c.link, textAlign: 'center' }}>{title}</Text>
    </PressableScale>
  );
}

export function TimerControls({ timer, offline, onTimer }: { timer: Timer; offline: boolean; onTimer: (a: 'start' | 'pause' | 'reset') => void }) {
  const { c } = useTheme();
  const t = useT();
  const note = timer.state === 'done' ? t('datesLive.timeUp') : timer.state === 'paused' ? t('datesLive.paused') : timer.state === 'idle' && !offline ? t('datesLive.bothPhones') : null;
  return (
    <View style={{ alignItems: 'center', gap: spacing.xs }}>
      {timer.state === 'idle' ? <Pill title={t('datesLive.startTimer')} onPress={() => onTimer('start')} /> : null}
      {timer.state === 'running' ? <Pill title={t('datesLive.pause')} onPress={() => onTimer('pause')} /> : null}
      {timer.state === 'paused' ? <Pill title={t('datesLive.resume')} onPress={() => onTimer('start')} /> : null}
      {timer.state !== 'idle' ? <LinkButton title={t('datesLive.reset')} onPress={() => onTimer('reset')} /> : null}
      {note ? <Text maxFontSizeMultiplier={1.8} style={{ fontFamily: fonts.medium, fontSize: 13, color: c.textMuted, textAlign: 'center' }}>{note}</Text> : null}
    </View>
  );
}

export function FeatureButton({ step, onOpen }: { step: DateStep; onOpen: (route: string) => void }) {
  const { c } = useTheme();
  const t = useT();
  const route = featureRoute(step.feature);
  if (!route || !step.feature) return null;
  const Icon = FEATURE_ICON[step.feature];
  return (
    <View style={{ alignItems: 'center', gap: spacing.sm }}>
      <Pill title={t(`datesLive.open_${step.feature}`)} icon={<Icon size={18} color={c.link} strokeWidth={2.2} />} onPress={() => onOpen(route)} />
      <Text maxFontSizeMultiplier={1.8} style={{ fontFamily: fonts.medium, fontSize: 13, color: c.textMuted, textAlign: 'center' }}>{t('datesLive.waitsHere')}</Text>
    </View>
  );
}

/** "Mika moved to step 4", for a few seconds. */
export function MovedToast({ text }: { text: string }) {
  const { them: mochiThem } = useMochiColours();
  const { c } = useTheme();
  return (
    <View style={{ alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: c.text, borderRadius: radii.pill, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }}>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"><Mochi size={32} color={mochiThem} still /></View>
      <Text maxFontSizeMultiplier={1.6} style={{ flexShrink: 1, fontFamily: fonts.bold, fontSize: 14, color: c.bg }}>{text}</Text>
    </View>
  );
}

export function StepTitle({ children }: { children: string }) {
  const { c } = useTheme();
  return <Text accessibilityRole="header" maxFontSizeMultiplier={1.4} style={{ fontFamily: fonts.display, fontSize: 30, lineHeight: 38, color: c.text, textAlign: 'center' }}>{children}</Text>;
}

export function StepBody({ step }: { step: DateStep }) {
  const { c } = useTheme();
  if (!step.body) return null;
  return <Text maxFontSizeMultiplier={2} style={{ fontFamily: fonts.medium, fontSize: 18, lineHeight: 26, color: c.textMuted, textAlign: 'center' }}>{step.body}</Text>;
}

export function StepCard({ step, firstLine, timer, note, moved, partnerAway, offline, onTimer, onOpen }: {
  step: DateStep; firstLine: string | null; timer: Timer; note: string | null; moved: string | null; partnerAway: boolean; offline: boolean;
  onTimer: (a: 'start' | 'pause' | 'reset') => void; onOpen: (route: string) => void;
}) {
  const { c } = useTheme();
  const question = step.kind === 'question';
  const first = firstLine ? <Text maxFontSizeMultiplier={1.8} style={{ fontFamily: fonts.semibold, fontSize: 16, color: c.textMuted, textAlign: 'center' }}>{firstLine}</Text> : null;
  return (
    <View style={{ flexGrow: 1, backgroundColor: c.surface, borderRadius: radii.hero, borderWidth: 1.5, borderColor: c.border, padding: spacing.xl, gap: spacing.lg }}>
      {moved ? <MovedToast text={moved} /> : null}
      {question && step.body ? (
        <>
          <Text maxFontSizeMultiplier={1.6} style={{ fontFamily: fonts.bold, fontSize: 14, color: c.link, textAlign: 'center' }}>{step.title}</Text>
          <View style={{ flexGrow: 1, justifyContent: 'center', gap: spacing.lg }}>
            <StepTitle>{step.body}</StepTitle>
            {first}
          </View>
        </>
      ) : (
        <>
          <StepTitle>{step.title}</StepTitle>
          <StepBody step={step} />
          {first}
          {step.kind === 'timer' ? <><TimerDigits timer={timer} size={72} /><TimerControls timer={timer} offline={offline} onTimer={onTimer} /></> : null}
          {step.kind === 'feature' ? <FeatureButton step={step} onOpen={onOpen} /> : null}
          <View style={{ flexGrow: 1 }} />
        </>
      )}
      {note ? (
        <View style={{ backgroundColor: c.butterTint, borderRadius: radii.md, padding: spacing.md }}>
          <Text maxFontSizeMultiplier={1.8} style={{ fontFamily: fonts.medium, fontSize: 14, color: c.onButter, textAlign: 'center' }}>{note}</Text>
        </View>
      ) : null}
      <Mochis partnerAway={partnerAway} />
    </View>
  );
}

export function StepFooter({ nextTitle, canBack, error, onNext, onBack }: {
  nextTitle: string | null; canBack: boolean; error: string | null; onNext: () => void; onBack: () => void;
}) {
  const t = useT();
  return (
    <View style={{ paddingTop: spacing.sm }}>
      <ErrorLine text={error} />
      <Button title={nextTitle ? t('datesLive.next', { title: nextTitle }) : t('datesLive.finish')} onPress={onNext} />
      {canBack ? <LinkButton title={t('datesLive.backStep')} onPress={onBack} /> : <View style={{ minHeight: 44 }} />}
    </View>
  );
}
