// Loads a stable fund snapshot before mounting the editable form state.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, ScrollView, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { BackRow } from '../PlaceholderScreen';
import { Button, Card, H1, LoadingSkeleton, PressableScale, Screen } from '../../ui';
import { InlineError } from '../InlineError';
import { KeyboardAvoid } from '../KeyboardAvoid';
import { Sheet } from './Sheet';
import { SwitchRow } from '../SwitchRow';
import { TwoPane } from '../TwoPane';
import { useFold } from '../../lib/useFold';
import { FundSetupSky } from './FundSky';
import { useFund, usePeople, usePutFundCache, useVisit } from '../../lib/visitHooks';
import { deleteFund, setFund } from '../../lib/fundApi';
import { amountInput, CURRENCIES, currencyFor, deviceCurrency, parseMoney } from '../../lib/money';
import { friendlyError, errorCode } from '../../lib/errors';
import { fundEditChanges, fundTargetValid } from '../../lib/fundLogic';
import { uuidv7 } from '../../sync/uuidv7';
import { useReleasedExit } from '../../lib/useReleasedExit';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii, spacing } from '../../theme/tokens';
import { goBack } from '../../lib/goBack';
export function FundForm({ setup, onDirtyChange, onDone }: { setup: boolean; onDirtyChange?: (dirty: boolean) => void; onDone?: () => void }) {
  const fundQ = useFund();
  const visitQ = useVisit();
  const router = useRouter();
  const fund = fundQ.data?.fund ?? null;
  useEffect(() => {
    // dismissTo goes back to the fund page under Edit (deleted here or by them) instead of stacking a second one.
    if (!setup && fundQ.data && !fund) router.dismissTo('/visit/fund' as never);
  }, [fund, fundQ.data, router, setup]);
  if (fundQ.isError && !fundQ.data) return <Screen><BackRow /><H1>Our visit fund</H1><InlineError message={friendlyError(fundQ.error)} busy={fundQ.isFetching} onRetry={() => void fundQ.refetch()} /></Screen>;
  if (!fundQ.data || (setup && !visitQ.data && !visitQ.isError)) return <Screen><BackRow /><H1>Our visit fund</H1><LoadingSkeleton rows={3} /></Screen>;
  if (!setup && !fund) return <Screen><LoadingSkeleton rows={2} /></Screen>;
  return <FundFormLoaded setup={setup} onDirtyChange={onDirtyChange} onDone={onDone} />;
}

function FundFormLoaded({ setup, onDirtyChange, onDone }: { setup: boolean; onDirtyChange?: (dirty: boolean) => void; onDone?: () => void }) {
  const { c } = useTheme();
  const router = useRouter();
  const fundQ = useFund();
  const visitQ = useVisit();
  const people = usePeople();
  const putCache = usePutFundCache();
  const fold = useFold();
  const stackedInputs = useWindowDimensions().fontScale >= 1.3;
  const fund = fundQ.data?.fund ?? null;
  const [title, setTitle] = useState(fund?.title ?? visitQ.data?.visit?.title ?? '');
  const [target, setTarget] = useState(fund?.target_minor == null || (fund.percent_only && !fund.can_show_amounts) ? '' : amountInput(fund.target_minor, fund.currency));
  const [currency, setCurrency] = useState(fund?.currency ?? deviceCurrency());
  const [percentOnly, setPercentOnly] = useState(fund?.percent_only ?? false);
  const [search, setSearch] = useState('');
  const [currencyOpen, setCurrencyOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [theirFund, setTheirFund] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const idRef = useRef(fund?.id ?? uuidv7());
  const saveRef = useRef(false);
  const seedTitle = fund?.title ?? visitQ.data?.visit?.title ?? '';
  const originally = useRef({ title: seedTitle, targetMinor: fund?.target_minor ?? null, currency: fund?.currency ?? deviceCurrency(), percentOnly: fund?.percent_only ?? false });
  const dirty = title !== originally.current.title || target !== (originally.current.targetMinor == null ? '' : amountInput(originally.current.targetMinor, originally.current.currency)) || currency !== originally.current.currency || percentOnly !== originally.current.percentOnly;
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => { if (fund && setup) setTheirFund(true); }, [fund?.id, setup]);
  const leave = useReleasedExit(dirty && !busy, (discard) => Alert.alert('Discard your changes?', 'This fund has not been saved.', [{ text: 'Keep editing', style: 'cancel' }, { text: 'Discard', style: 'destructive', onPress: discard }]));
  const otherCanShow = !!fund?.percent_only && !fund.can_show_amounts;
  const entriesExist = !!fundQ.data?.entries.length;
  const parsed = parseMoney(target, currency);
  const needsTarget = setup || currency !== originally.current.currency;
  const canKeepHiddenTarget = !!fund?.percent_only;
  const targetValid = fundTargetValid({ isSetup: setup, target, parsed, canKeepHiddenTarget, needsTarget });
  const canSave = !!title.trim() && targetValid;
  // My own fund (the id this form saves under) is never announced as theirs.
  const showsTheirFund = (theirFund || (setup && !!fund)) && fund?.id !== idRef.current;
  const filtered = useMemo(() => CURRENCIES.filter((x) => `${x.name} ${x.code}`.toLowerCase().includes(search.toLowerCase())), [search]);
  const updatePercent = (next: boolean) => {
    if (next && !percentOnly) {
      Alert.alert('Hide every amount?', 'You’ll both see the percent only. Only you can turn this off.', [
        { text: 'Keep amounts', style: 'cancel' },
        { text: 'Hide amounts', onPress: () => setPercentOnly(true) },
      ]);
      return;
    }
    setPercentOnly(next);
  };
  const save = async () => {
    if (saveRef.current || !canSave) return;
    saveRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const old = originally.current;
      const titleValue = title.trim().slice(0, 80);
      const changes = fundEditChanges({ title: titleValue, targetMinor: target ? parsed : null, currency, percentOnly }, old, setup);
      const view = await setFund({ id: idRef.current, ...changes });
      // Setup closes first: once the cache holds my new fund, this form must already be done.
      if (setup) onDone?.();
      await putCache(view);
      if (!setup) leave(() => goBack());
    } catch (e) {
      if (errorCode(e) === 'FUND_EXISTS') {
        await fundQ.refetch();
        if (dirty) setTheirFund(true);
        else onDone?.();
      }
      else setError(friendlyError(e));
    } finally {
      saveRef.current = false;
      setBusy(false);
    }
  };
  // The delete question's button holds an older render, so the newest fund is read through a ref.
  const fundIdRef = useRef(fund?.id);
  fundIdRef.current = fund?.id;
  /** False (and says why) when the fund on the server is no longer the one in this form. */
  const sameFund = () => {
    if (fundIdRef.current === idRef.current) return true;
    setError('This fund has changed. Go back and open it again.');
    return false;
  };
  const remove = async () => {
    if (saveRef.current || !fund || !sameFund()) return;
    saveRef.current = true;
    setBusy(true);
    setDeleting(true);
    setError(null);
    try {
      // No navigation here: once the cache has no fund, FundForm above goes back to the set up page.
      await putCache(await deleteFund(idRef.current));
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      saveRef.current = false;
      setBusy(false);
      setDeleting(false);
    }
  };
  const askDelete = () => sameFund() && Alert.alert('Delete this fund?', 'The goal, amounts and notes go away for both of you. Your real money isn’t touched.', [
    { text: 'Keep it', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: () => void remove() },
  ]);
  const label = { fontFamily: fonts.bold, fontSize: 12, letterSpacing: 0.5, color: c.textMuted, marginBottom: spacing.xs } as const;
  const input = { minHeight: 50, borderWidth: 1.5, borderColor: c.edgeButton, borderRadius: radii.input, paddingHorizontal: spacing.md, color: c.text, fontFamily: fonts.medium, fontSize: 16, backgroundColor: c.surface } as const;
  // One column; in book posture it sits in the first pane, clear of the hinge.
  return <Screen wide style={{ padding: 0 }}>
    <TwoPane showRight={fold.book} right={null} left={<KeyboardAvoid behavior="padding" style={{ flex: 1 }}>
      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xl }}>
        <BackRow />
        {showsTheirFund ? <Card quiet>
          <Text style={{ fontFamily: fonts.medium, color: c.text }}>{`${people.partner ?? 'Your person'} started a fund while you were here.`}</Text>
          <Button title="See theirs" onPress={() => leave(() => {
            if (setup) onDone?.();
            else router.replace('/visit/fund' as never);
          })} />
        </Card> : null}
        <H1>Our visit fund</H1>
        {setup ? <FundSetupSky /> : null}
        <Card>
          <Text style={label}>GOAL NAME</Text>
          <TextInput accessibilityLabel="Goal name" value={title} onChangeText={(value) => setTitle(value.slice(0, 80))} maxLength={80} placeholder="Christmas in Singapore" placeholderTextColor={c.textMuted} style={[input, { marginBottom: spacing.md }]} />
          <View style={{ flexDirection: stackedInputs ? 'column' : 'row', gap: spacing.md, alignItems: 'flex-start' }}>
            <View style={{ flex: stackedInputs ? undefined : 2, width: stackedInputs ? '100%' : undefined }}>
              <Text style={label}>TARGET</Text>
              {otherCanShow ? <>
                <TextInput accessibilityLabel="Target, hidden" editable={false} value="" placeholder="Hidden" placeholderTextColor={c.textMuted} style={[input, { marginBottom: spacing.xs }]} />
                <Text style={{ color: c.textMuted, fontFamily: fonts.medium, fontSize: 13, marginBottom: spacing.md }}>{`${people.partner ?? 'Your person'} hid the amounts. Only they can show them again.`}</Text>
              </> : fund?.percent_only && fund.can_show_amounts ? <>
                <TextInput keyboardType={currencyFor(currency).digits === 0 ? 'number-pad' : 'decimal-pad'} value={target} onChangeText={setTarget} accessibilityLabel="Target, hidden" placeholder="Hidden" placeholderTextColor={c.textMuted} style={[input, { marginBottom: spacing.xs }]} />
                <Text style={{ color: c.textMuted, fontFamily: fonts.medium, fontSize: 13, marginBottom: spacing.md }}>Leave it as it is, or type a new one.</Text>
              </> : <TextInput keyboardType={currencyFor(currency).digits === 0 ? 'number-pad' : 'decimal-pad'} value={target} onChangeText={setTarget} accessibilityLabel="Target" placeholder="1,200" placeholderTextColor={c.textMuted} style={[input, { marginBottom: spacing.md }]} />}
            </View>
            <View style={{ flex: stackedInputs ? undefined : 1, width: stackedInputs ? '100%' : undefined }}>
              <Text style={label}>CURRENCY</Text>
              <PressableScale disabled={entriesExist || otherCanShow} onPress={() => setCurrencyOpen(true)} accessibilityRole="button" accessibilityLabel={`Currency, ${currencyFor(currency).name}, ${currency}. Change`} style={[input, { minHeight: 50, justifyContent: 'center', paddingVertical: spacing.sm }]}>
                <Text style={{ color: c.text, fontFamily: fonts.bold, fontSize: 15 }}>{currency}</Text>
              </PressableScale>
            </View>
          </View>
          {entriesExist ? <Text style={{ color: c.textMuted, fontFamily: fonts.medium, fontSize: 13, marginBottom: spacing.md }}>The currency stays once money has been added.</Text> : null}
        </Card>
        <SwitchRow label="Show percent only" hint="Hides every amount" value={percentOnly} disabled={otherCanShow} onChange={updatePercent}
          frame={(content) => <Card style={{ minHeight: 64, padding: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>{content}</Card>}>
          <Text style={{ color: c.text, fontFamily: fonts.bold }}>Show percent only</Text><Text style={{ color: c.textMuted, fontFamily: fonts.medium, fontSize: 13 }}>Hides every amount</Text>
        </SwitchRow>
        <Text style={{ textAlign: 'center', fontFamily: fonts.medium, color: c.textMuted, marginBottom: spacing.md }}>Farbeat only keeps count. Your money stays with you.</Text>
        {error ? <InlineError message={error} onRetry={() => setError(null)} /> : null}
        {!setup ? <PressableScale disabled={busy} onPress={askDelete} accessibilityRole="button" accessibilityState={{ disabled: busy }} style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: c.danger, fontFamily: fonts.bold }}>Delete this fund</Text>
        </PressableScale> : null}
      </ScrollView>
      <View style={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.sm }}>
        <Button title={busy && !deleting ? 'Saving…' : setup ? 'Start saving' : 'Save'} disabled={!canSave || busy || showsTheirFund} onPress={() => void save()} />
      </View>
    </KeyboardAvoid>} />
    <Sheet visible={currencyOpen} title="Choose a currency" onClose={() => setCurrencyOpen(false)} keyboardAware>
      <TextInput value={search} onChangeText={setSearch} placeholder="Search currencies" placeholderTextColor={c.textMuted} style={[input,{ marginBottom: spacing.sm }]} />
      {(() => {
        const selected = currencyFor(deviceCurrency());
        const ordered = [...filtered].sort((a, b) => Number(b.code === selected.code) - Number(a.code === selected.code));
        if (!ordered.length) return <Text style={{ fontFamily: fonts.medium, color: c.textMuted }}>No currency matches that.</Text>;
        return ordered.map((item) => <PressableScale key={item.code} onPress={() => { setCurrency(item.code); setCurrencyOpen(false); }} style={{ minHeight: 48, justifyContent: 'center' }} accessibilityRole="button" accessibilityLabel={`${item.name}, ${item.code}`}>
          <Text style={{ fontFamily: fonts.medium, color: c.text }}>{`${item.name} · ${item.code}`}</Text>
        </PressableScale>);
      })()}
    </Sheet>
  </Screen>;
}
