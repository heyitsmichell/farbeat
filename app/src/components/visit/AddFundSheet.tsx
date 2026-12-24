// Collect one idempotent amount and note for the shared visit fund.
import { useEffect, useRef, useState } from 'react';
import { Alert, Platform, Text, TextInput, View } from 'react-native';
import { Button, PressableScale } from '../../ui';
import { Sheet } from './Sheet';
import { addToFund, getFund, type FundView } from '../../lib/fundApi';
import { currencyFor, formatMoney, parseMoney } from '../../lib/money';
import { landedAsSent, landedEntry } from '../../lib/fundLogic';
import { errorCode, friendlyError } from '../../lib/errors';
import { uuidv7 } from '../../sync/uuidv7';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii, spacing } from '../../theme/tokens';

export function AddFundSheet({ visible, currency, hidden, partner, onClose, onSaved, onNoFund }: {
  visible: boolean;
  currency: string;
  hidden: boolean;
  partner: string;
  onClose: () => void;
  onSaved: (view: FundView) => void;
  onNoFund: () => void;
}) {
  const { c } = useTheme();
  const currentCurrency = currencyFor(currency);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const sent = useRef<{ id: string; fingerprint: string } | null>(null);
  const busyRef = useRef(false);
  const amountRef = useRef<React.ElementRef<typeof TextInput>>(null);
  const focusTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(focusTimer.current), [visible]);
  const fingerprint = `${amount}\u0000${note}`;
  const minor = parseMoney(amount, currency);
  const typed = !!(amount || note);
  // Long amounts shrink so the symbol and every digit stay on one line.
  const amountSize = Math.min(42, Math.floor(420 / (currentCurrency.symbol.length + Math.max(1, amount.length))));
  const amountText = { fontFamily: fonts.number, fontSize: amountSize, color: c.reunionAccent } as const;

  const clearDraft = () => {
    setAmount('');
    setNote('');
    setNotice(null);
    sent.current = null;
  };

  const close = () => {
    if (busyRef.current) return;
    if (!typed) {
      onClose();
      return;
    }
    Alert.alert('Close without adding?', 'Your note and amount will be cleared.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Close', style: 'destructive', onPress: () => {
        if (busyRef.current) return;
        clearDraft();
        onClose();
      } },
    ]);
  };

  const add = async () => {
    if (busyRef.current || minor === null || minor < 1 || minor > 10_000_000_000 || note.length > 80) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    const previous = sent.current;
    try {
      // A retry keeps its id, even with a changed draft: the server saves one id once.
      const id = previous?.id ?? uuidv7();
      if (previous && previous.fingerprint !== fingerprint) {
        const checked = await getFund();
        if (landedEntry(checked, previous.id)) {
          onSaved(checked);
          clearDraft();
          setNotice('Your first try was saved.');
          return;
        }
      }

      sent.current = { id, fingerprint };
      const sentNote = note.trim() || null;
      const finish = (view: FundView) => {
        onSaved(view);
        clearDraft();
        if (landedEntry(view, id) && !landedAsSent(view, id, minor, sentNote)) setNotice('Your first try was saved.');
        else onClose();
      };
      try {
        finish(await addToFund(id, minor, sentNote));
      } catch (cause) {
        if (errorCode(cause) === 'NO_FUND') {
          onNoFund();
          onClose();
          return;
        }
        try {
          const view = await getFund();
          if (landedEntry(view, id)) {
            finish(view);
            return;
          }
        } catch {
          // Keep the draft and id so a retry cannot add the same amount twice.
        }
        setError(friendlyError(cause));
      }
    } catch (cause) {
      setError(friendlyError(cause));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const field = {
    minHeight: 54,
    borderWidth: 1.5,
    borderColor: c.edgeButton,
    borderRadius: radii.input,
    paddingHorizontal: spacing.md,
    color: c.text,
    fontFamily: fonts.number,
    fontSize: 24,
    backgroundColor: c.surface,
  } as const;

  return <Sheet visible={visible} title="What did you put aside?" onClose={close} keyboardAware onShow={() => {
    // Android: autoFocus runs before the Modal window has focus, so the keyboard stays shut.
    if (Platform.OS !== 'android') return;
    clearTimeout(focusTimer.current);
    focusTimer.current = setTimeout(() => amountRef.current?.focus(), 100);
  }}>
    {notice ? <Text accessibilityLiveRegion="polite" accessibilityRole="text" style={{ fontFamily: fonts.medium, color: c.text, textAlign: 'center' }}>{notice}</Text> : null}
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
      <Text maxFontSizeMultiplier={1.2} style={amountText}>{currentCurrency.symbol}</Text>
      <View style={{ flexShrink: 1 }}>
        {/* Unseen copy of the amount: it gives the field exactly the width of what it shows. */}
        <Text accessibilityElementsHidden importantForAccessibility="no-hide-descendants" numberOfLines={1} maxFontSizeMultiplier={1.2} style={[amountText, { opacity: 0, paddingHorizontal: spacing.xs }]}>{amount || '0'}</Text>
        <TextInput ref={amountRef} autoFocus={Platform.OS !== 'android'} editable={!busy} keyboardType={currentCurrency.digits === 0 ? 'number-pad' : 'decimal-pad'} value={amount} onChangeText={(value) => {
          setAmount(value);
          setNotice(null);
        }} placeholder="0" placeholderTextColor={c.textMuted} maxFontSizeMultiplier={1.2} style={[amountText, { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, padding: 0, textAlign: 'center' }]} accessibilityLabel={`Amount in ${currentCurrency.name}`} />
      </View>
    </View>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing.sm }}>
      {currentCurrency.quick.map((value) => {
        const label = formatMoney(value * (10 ** currentCurrency.digits), currency);
        return <PressableScale key={value} disabled={busy} onPress={() => setAmount(String(value))} accessibilityRole="button" accessibilityLabel={`Set amount to ${label}`} style={{ minHeight: 44, borderRadius: radii.pill, paddingHorizontal: spacing.md, justifyContent: 'center', backgroundColor: c.surface, borderWidth: 1.5, borderColor: c.edgeButton }}>
          <Text style={{ fontFamily: fonts.bold, color: c.text }}>{label}</Text>
        </PressableScale>;
      })}
    </View>
    <TextInput editable={!busy} value={note} onChangeText={(value) => {
      setNote(value.slice(0, 80));
      setNotice(null);
    }} maxLength={80} placeholder="skipped two taxis" placeholderTextColor={c.textMuted} style={[field, { fontFamily: fonts.hand, fontSize: 20, borderRadius: radii.pill }]} accessibilityLabel="Note, optional" />
    <Text style={{ fontFamily: fonts.medium, color: c.textMuted, textAlign: 'center' }}>{hidden ? `${partner} will see your note, not the amount.` : `${partner} will see the amount and your note.`}</Text>
    {error ? <Text accessibilityRole="alert" style={{ color: c.danger, fontFamily: fonts.medium, textAlign: 'center' }}>{error}</Text> : null}
    <Button title={busy ? 'Adding…' : 'Add to our fund'} disabled={busy || minor === null || minor < 1 || minor > 10_000_000_000} onPress={() => void add()} />
    <Button title="Cancel" variant="ghost" disabled={busy} onPress={close} />
  </Sheet>;
}
