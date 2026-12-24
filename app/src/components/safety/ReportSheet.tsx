// "Report this letter": one optional note, then a thank you. Figma 204:2084.
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Text } from 'react-native';
import { useRouter } from 'expo-router';
import { Button } from '../../ui';
import { useT } from '../../i18n';
import { friendlyError } from '../../lib/errors';
import { newId } from '../../lib/data';
import { sendSafetyReport, type ItemKind } from '../../lib/safetyApi';
import { useTheme } from '../../theme/useTheme';
import { fonts } from '../../theme/tokens';
import { ErrorLine } from '../dates/live/Bits';
import { Sheet } from '../visit/Sheet';
import { NoteField } from './NoteField';

export function ReportSheet({ visible, kind, itemId, name, onClose, onReported }: {
  visible: boolean; kind: ItemKind; itemId: string; name: string | null; onClose: () => void;
  /** After the sheet is gone and the report was sent: refresh, and leave the page if it showed the item. */
  onReported: () => void;
}) {
  const { c } = useTheme();
  const t = useT();
  const router = useRouter();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const id = useRef(newId());
  const toSafety = useRef(false);
  useEffect(() => { id.current = newId(); setNote(''); setSent(false); setErr(null); }, [itemId]);

  const close = () => { if (!busy) onClose(); };
  const send = async () => {
    if (busy) return;
    setBusy(true); setErr(null);
    try {
      await sendSafetyReport(id.current, { kind, itemId }, null, note);
      setSent(true);
      AccessibilityInfo.announceForAccessibility(t('safety.report.sentTitle'));
    } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  };
  const safety = () => { toSafety.current = true; close(); };
  const onClosed = () => {
    const go = toSafety.current;
    toSafety.current = false;
    if (sent) onReported();
    if (go) router.push('/safety' as never);
  };
  const text = (s: string) => <Text maxFontSizeMultiplier={1.8} style={{ fontFamily: fonts.medium, fontSize: 15, lineHeight: 22, color: c.textMuted, textAlign: 'center' }}>{s}</Text>;
  return (
    <Sheet visible={visible} title={sent ? t('safety.report.sentTitle') : t(`safety.report.item_${kind}`)} onClose={close} onClosed={onClosed} keyboardAware>
      {sent ? (
        <>
          {text(name ? t('safety.report.sentName', { name }) : t('safety.report.sentThey'))}
          <Button title={t('safety.done')} onPress={close} />
        </>
      ) : (
        <>
          {text(name ? t('safety.report.itemBodyName', { name }) : t('safety.report.itemBodyThey'))}
          <NoteField value={note} onChange={setNote} editable={!busy} placeholder={t('safety.report.noteLabel')} />
          <ErrorLine text={err} />
          <Button title={busy ? t('safety.report.sending') : t('safety.report.send')} onPress={() => void send()} disabled={busy} />
        </>
      )}
      <Button title={t('safety.report.unsafe')} variant="ghost" onPress={safety} disabled={busy} />
    </Sheet>
  );
}
