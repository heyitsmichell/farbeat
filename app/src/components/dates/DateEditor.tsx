// Make or edit the couple's own date night: a name and one to eight steps.
import { useEffect, useRef, useState } from 'react';
import { Alert, Keyboard, ScrollView, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ChevronDown, ChevronUp, Minus, Plus, X, type LucideIcon } from 'lucide-react-native';
import { useT } from '../../i18n';
import { deleteDateKit, saveDateKit, type CustomStep } from '../../lib/datesApi';
import { canSaveOwn, cleanSteps, moveStep, OWN_TITLE_MAX, STEP_TITLE_MAX, stepMinutes, stepTimer, STEPS_MAX, TIMER_DEFAULT_S, TIMER_MAX_S } from '../../lib/dates';
import { useDateKit, useDateNights, useRefreshDates } from '../../lib/datesHooks';
import { errorCode, friendlyError } from '../../lib/errors';
import { useIsLive } from '../../lib/pro';
import { useReleasedExit } from '../../lib/useReleasedExit';
import { uuidv7 } from '../../sync/uuidv7';
import { Body, Button, H1, PressableScale, Screen } from '../../ui';
import { BackRow } from '../PlaceholderScreen';
import { KeyboardAvoid } from '../KeyboardAvoid';
import { Sheet } from '../visit/Sheet';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii, spacing } from '../../theme/tokens';
import { DateProSheet } from './DateProSheet';
import { Tag } from './KitCards';
import { QueryNotice } from './Loading';

const KINDS = ['do', 'timer', 'question'] as const;
const KIND_LABEL = { do: 'dates.own.kindDo', timer: 'dates.own.kindTimer', question: 'dates.own.kindQuestion' } as const;
type Draft = { title: string; steps: (CustomStep & { key: string })[] };
const EMPTY: Draft = { title: '', steps: [] };
const snapshot = (d: Draft) => JSON.stringify([d.title.trim(), cleanSteps(d.steps)]);

export function DateEditor({ kitId }: { kitId?: string }) {
  const { c } = useTheme();
  const t = useT();
  const router = useRouter();
  const nights = useDateNights();
  const kitQ = useDateKit(kitId ?? '');
  const refresh = useRefreshDates();
  const live = useIsLive();
  const [origin, setOrigin] = useState<Draft | null>(kitId ? null : EMPTY);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [editing, setEditing] = useState<{ index: number | null; step: CustomStep } | null>(null);
  const [asked, setAsked] = useState(false);
  const [deleting, setDeleting] = useState(false); // the delete sheet is open
  const deleted = useRef(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const flying = useRef(false);
  const newId = useRef<string | null>(null); // one per draft, so a retried save is the same date night

  const kit = kitQ.data;
  useEffect(() => {
    if (origin || !kit?.steps) return;
    const loaded: Draft = {
      title: kit.title,
      steps: kit.steps.map((s) => ({ key: uuidv7(), title: s.title, body: s.body, kind: s.kind === 'feature' ? 'do' : s.kind, seconds: s.seconds, first: s.first })),
    };
    setOrigin(loaded); setDraft(loaded);
  }, [kit, origin]);

  const dirty = !!origin && snapshot(draft) !== snapshot(origin);
  const leave = useReleasedExit(dirty, (discard) => Alert.alert(t('dates.own.discardAsk'), t('dates.own.discardBody'), [
    { text: t('dates.own.discardKeep'), style: 'cancel' },
    { text: t('dates.own.discardYes'), style: 'destructive', onPress: discard },
  ]));

  const pro = nights.data?.pro;
  const title = t(kitId ? 'dates.own.editTitle' : 'dates.own.makeTitle');
  const header = (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <BackRow />
      {pro === false ? <Tag kind="pro" /> : null}
    </View>
  );

  if (!origin) {
    return (
      <Screen>
        {header}
        <H1>{title}</H1>
        {/* A lapsed couple is sent no steps, so there is nothing to edit until Pro is back. */}
        {kit && !kit.steps ? (
          <>
            <Body muted>{friendlyError('PRO_REQUIRED')}</Body>
            <Button title={t('dates.past.see')} onPress={() => setAsked(true)} />
            <DateProSheet visible={asked && !live && pro === false} onClose={() => setAsked(false)} />
          </>
        ) : <QueryNotice q={kitQ} />}
      </Screen>
    );
  }

  const save = async () => {
    if (flying.current || !canSaveOwn(draft.title, draft.steps)) return;
    Keyboard.dismiss(); setError(null);
    if (pro === false) { setAsked(true); return; }
    flying.current = true; setBusy(true);
    newId.current ??= uuidv7();
    try {
      const id = kitId ?? newId.current;
      await saveDateKit(id, draft.title.trim(), cleanSteps(draft.steps));
      await refresh().catch(() => {});
      leave(() => { if (kitId && router.canGoBack()) router.back(); else router.replace(`/dates/${id}` as never); });
    } catch (e) {
      if (errorCode(e) === 'PRO_REQUIRED') setAsked(true);
      else setError(errorCode(e) === 'LIMIT_REACHED' ? t('dates.own.limit') : friendlyError(e));
    } finally { flying.current = false; setBusy(false); }
  };

  const remove = async () => {
    if (flying.current || !kitId) return;
    flying.current = true; setBusy(true); setDeleteError(null);
    try {
      await deleteDateKit(kitId);
      await refresh().catch(() => {});
      // The page changes once the sheet has slid away, or it would freeze halfway. Stays busy until then.
      deleted.current = true;
      setDeleting(false);
    } catch (e) { setDeleteError(friendlyError(e)); flying.current = false; setBusy(false); }
  };
  const afterDelete = () => { if (deleted.current) leave(() => router.dismissTo('/dates' as never)); };

  const done = () => {
    if (!editing || !editing.step.title.trim()) return;
    setDraft((d) => ({
      ...d,
      steps: editing.index === null ? [...d.steps, { ...editing.step, key: uuidv7() }] : d.steps.map((s, i) => (i === editing.index ? { ...s, ...editing.step } : s)),
    }));
    setEditing(null);
  };
  const setStep = (patch: Partial<CustomStep>) => setEditing((e) => e && { ...e, step: { ...e.step, ...patch } });
  const kindLine = (s: CustomStep) => (s.kind === 'timer' ? t('dates.own.kindTimed', { count: stepMinutes(s.seconds) }) : t(KIND_LABEL[s.kind]));

  const iconButton = (Icon: LucideIcon, label: string, onPress: () => void, disabled?: boolean, round?: boolean) => (
    <PressableScale onPress={onPress} disabled={disabled} accessibilityLabel={label}
      style={{ width: 44, height: 44, borderRadius: 22, borderWidth: round ? 2 : 0, borderColor: c.edgeButton, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.3 : 1 }}>
      <Icon size={20} color={c.textMuted} />
    </PressableScale>
  );
  const input = { fontFamily: fonts.semibold, fontSize: 16, color: c.text, backgroundColor: c.surface, borderWidth: 2, borderColor: c.edgeButton, borderRadius: radii.pill, paddingHorizontal: spacing.lg, minHeight: 48 } as const;
  const label = { fontFamily: fonts.bold, fontSize: 13, color: c.textMuted, marginBottom: spacing.xs } as const;

  return (
    <Screen style={{ padding: 0 }}>
      <KeyboardAvoid behavior="padding" style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: spacing.lg }}>
          {header}
          <H1>{title}</H1>
          <View pointerEvents={busy ? 'none' : 'auto'}>
            <Text style={label}>{t('dates.own.name')}</Text>
            <TextInput value={draft.title} onChangeText={(v) => setDraft((d) => ({ ...d, title: v.slice(0, OWN_TITLE_MAX) }))} maxLength={OWN_TITLE_MAX}
              accessibilityLabel={t('dates.own.name')} placeholder={t('dates.own.namePlaceholder')} placeholderTextColor={c.textMuted} style={input} />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', marginTop: spacing.lg, marginBottom: spacing.sm }}>
              <Text accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 22, color: c.text }}>{t('dates.own.steps')}</Text>
              <Text style={{ fontFamily: fonts.medium, fontSize: 14, color: c.textMuted }}>{t('dates.own.count', { count: draft.steps.length, max: STEPS_MAX })}</Text>
            </View>
            {draft.steps.map((s, i) => (
              <View key={s.key} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, backgroundColor: c.surface, borderRadius: radii.card, borderWidth: 1.5, borderColor: c.border, padding: spacing.xs, marginBottom: spacing.sm }}>
                <View>
                  {iconButton(ChevronUp, t('dates.own.up', { title: s.title }), () => setDraft((d) => ({ ...d, steps: moveStep(d.steps, i, -1) })), i === 0)}
                  {iconButton(ChevronDown, t('dates.own.down', { title: s.title }), () => setDraft((d) => ({ ...d, steps: moveStep(d.steps, i, 1) })), i === draft.steps.length - 1)}
                </View>
                <PressableScale onPress={() => setEditing({ index: i, step: s })} accessibilityLabel={t('dates.own.editA11y', { number: i + 1, title: s.title, kind: kindLine(s) })}
                  containerStyle={{ flex: 1 }} style={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                  <View style={{ minWidth: 26, minHeight: 26, borderRadius: 13, backgroundColor: c.blushTint, alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: c.onBlush }}>{i + 1}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{s.title}</Text>
                    <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: c.textMuted }}>{kindLine(s)}</Text>
                  </View>
                </PressableScale>
                {iconButton(X, t('dates.own.remove', { title: s.title }), () => setDraft((d) => ({ ...d, steps: d.steps.filter((x) => x.key !== s.key) })))}
              </View>
            ))}
            {draft.steps.length < STEPS_MAX ? <Button title={t('dates.own.addStep')} variant="ghost" onPress={() => setEditing({ index: null, step: { title: '', kind: 'do' } })} /> : null}
          </View>
        </ScrollView>
        <View style={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.sm }}>
          {error ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.text, textAlign: 'center' }}>{error}</Text> : null}
          {kitId ? (
            <PressableScale onPress={() => { setDeleteError(null); setDeleting(true); }} disabled={busy} accessibilityLabel={t('dates.own.delete')} style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.link }}>{t('dates.own.delete')}</Text>
            </PressableScale>
          ) : null}
          <Button title={busy && !deleting && !deleted.current ? t('dates.saving') : t(kitId ? 'dates.own.saveChanges' : 'dates.own.save')} onPress={() => { void save(); }} disabled={busy || !canSaveOwn(draft.title, draft.steps)} />
        </View>
      </KeyboardAvoid>
      <Sheet visible={!!editing} keyboardAware title={t(editing?.index === null ? 'dates.own.addStep' : 'dates.own.changeStep')} onClose={() => setEditing(null)}>
        {editing ? (
          <>
            <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
              {KINDS.map((k) => {
                const on = editing.step.kind === k;
                return (
                  <PressableScale key={k} onPress={() => setStep({ kind: k })} accessibilityRole="radio" accessibilityLabel={t(KIND_LABEL[k])} accessibilityState={{ selected: on, checked: on }} containerStyle={{ flexGrow: 1 }}
                    style={{ minHeight: 44, paddingHorizontal: spacing.md, borderRadius: radii.pill, borderWidth: 2, borderColor: on ? c.primary : c.edgeButton, backgroundColor: on ? c.blushTint : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: on ? c.link : c.text }}>{t(KIND_LABEL[k])}</Text>
                  </PressableScale>
                );
              })}
            </View>
            <View>
              <Text style={label}>{t('dates.own.what')}</Text>
              <TextInput value={editing.step.title} onChangeText={(v) => setStep({ title: v.slice(0, STEP_TITLE_MAX) })} maxLength={STEP_TITLE_MAX} accessibilityLabel={t('dates.own.what')} returnKeyType="done" onSubmitEditing={done} style={input} />
            </View>
            {editing.step.kind === 'timer' ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm }}>
                <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{t('dates.own.howLong')}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                  {iconButton(Minus, t('dates.own.shorter'), () => setStep({ seconds: stepTimer(editing.step.seconds, -1) }), (editing.step.seconds ?? TIMER_DEFAULT_S) <= 60, true)}
                  <Text accessibilityLiveRegion="polite" style={{ fontFamily: fonts.number, fontSize: 20, color: c.text }}>{t('dates.minutes', { count: stepMinutes(editing.step.seconds) })}</Text>
                  {iconButton(Plus, t('dates.own.longer'), () => setStep({ seconds: stepTimer(editing.step.seconds, 1) }), (editing.step.seconds ?? TIMER_DEFAULT_S) >= TIMER_MAX_S, true)}
                </View>
              </View>
            ) : null}
            <View>
              <Button title={t(editing.index === null ? 'dates.own.add' : 'dates.own.keep')} onPress={done} disabled={!editing.step.title.trim()} />
              <Button title={t('dates.own.cancel')} variant="ghost" onPress={() => setEditing(null)} />
            </View>
          </>
        ) : null}
      </Sheet>
      <Sheet visible={deleting} title={t('dates.own.deleteAsk')} onClose={() => { if (!flying.current) setDeleting(false); }} onClosed={afterDelete}>
        <Body muted style={{ textAlign: 'center' }}>{t('dates.own.deleteBody')}</Body>
        {deleteError ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.text, textAlign: 'center' }}>{deleteError}</Text> : null}
        <View>
          <Button title={t(busy ? 'dates.own.deleting' : 'dates.own.deleteYes')} onPress={() => { void remove(); }} disabled={busy} />
          <Button title={t('dates.own.deleteKeep')} variant="ghost" onPress={() => setDeleting(false)} disabled={busy} />
        </View>
      </Sheet>
      <DateProSheet visible={asked && !live && pro === false} onClose={() => setAsked(false)} />
    </Screen>
  );
}
