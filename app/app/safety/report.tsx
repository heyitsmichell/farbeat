// Report the person: a reason, an optional note, then a thank you. Figma 210:10725, 210:10774.
import { useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Body, Button, H1, PressableScale, Screen } from '../../src/ui';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { KeyboardAvoid, scrollToEndWhenKeyboardUp } from '../../src/components/KeyboardAvoid';
import { ErrorLine } from '../../src/components/dates/live/Bits';
import { NoteField } from '../../src/components/safety/NoteField';
import { Sheet } from '../../src/components/visit/Sheet';
import { useT } from '../../src/i18n';
import { friendlyError } from '../../src/lib/errors';
import { goBack } from '../../src/lib/goBack';
import { newId } from '../../src/lib/data';
import { REASONS, sendSafetyReport, useSafetyPerson, type Reason } from '../../src/lib/safetyApi';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii, spacing } from '../../src/theme/tokens';

export default function ReportPerson() {
  const { c } = useTheme();
  const t = useT();
  const router = useRouter();
  const person = useSafetyPerson();
  const name = person?.name ?? null;
  const [reason, setReason] = useState<Reason | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const id = useRef(newId());
  const block = useRef(false);
  const scroller = useRef<any>(null);
  const send = async () => {
    if (!person || !reason || busy) return;
    setBusy(true); setErr(null);
    try {
      await sendSafetyReport(id.current, { kind: 'person', coupleId: person.coupleId }, reason, note);
      setSent(true);
    } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  };
  const [closing, setClosing] = useState(false);
  const leave = (alsoBlock: boolean) => { block.current = alsoBlock; setClosing(true); };
  const muted = (s: string) => <Text maxFontSizeMultiplier={1.8} style={{ fontFamily: fonts.medium, fontSize: 15, lineHeight: 22, color: c.textMuted, textAlign: 'center' }}>{s}</Text>;
  return (
    <Screen style={{ padding: 0 }}>
      <KeyboardAvoid behavior="padding" style={{ flex: 1 }}>
        <ScrollView ref={scroller} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: spacing.md, gap: spacing.sm }}>
          <BackRow />
          <H1 style={{ marginBottom: 0 }}>{name ? t('safety.reportName', { name }) : t('safety.reportThey')}</H1>
          <Body muted>{name ? t('safety.report.aboutName', { name }) : t('safety.report.aboutThey')}</Body>
          <View accessibilityRole="radiogroup" style={{ gap: spacing.sm }}>
            {REASONS.map((r) => {
              const on = reason === r;
              return (
                <PressableScale key={r} onPress={() => setReason(r)} disabled={busy} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={t(`safety.report.${r}`)}
                  style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: spacing.md, borderRadius: radii.md, borderWidth: 1.5, borderColor: on ? c.link : c.border, backgroundColor: on ? c.glow : c.surface, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }}>
                  <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: on ? c.link : c.textMuted, alignItems: 'center', justifyContent: 'center' }}>
                    {on ? <View style={{ width: 11, height: 11, borderRadius: 6, backgroundColor: c.link }} /> : null}
                  </View>
                  <Text maxFontSizeMultiplier={1.8} style={{ flex: 1, fontFamily: fonts.bold, fontSize: 16, color: c.text }}>{t(`safety.report.${r}`)}</Text>
                </PressableScale>
              );
            })}
          </View>
          <Text maxFontSizeMultiplier={1.8} style={{ fontFamily: fonts.bold, fontSize: 14, color: c.text, marginTop: spacing.sm }}>{t('safety.report.noteLabel')}</Text>
          <NoteField value={note} onChange={setNote} editable={!busy} placeholder={t('safety.report.notePlaceholder')} onFocus={scrollToEndWhenKeyboardUp(scroller)} />
          <Text maxFontSizeMultiplier={1.8} style={{ fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, color: c.textMuted }}>{t('safety.report.privacy')}</Text>
        </ScrollView>
        <View style={{ paddingHorizontal: 16, paddingBottom: spacing.sm }}>
          <ErrorLine text={err} />
          <Button title={busy ? t('safety.report.sending') : t('safety.report.send')} onPress={() => void send()} disabled={busy || !reason || !person} />
        </View>
      </KeyboardAvoid>
      <Sheet visible={sent && !closing} title={t('safety.report.sentTitle')} onClose={() => leave(false)}
        onClosed={() => { if (block.current) router.dismissTo({ pathname: '/safety', params: { block: '1' } } as never); else goBack(); }}>
        {muted(name ? t('safety.report.sentName', { name }) : t('safety.report.sentThey'))}
        {person && !person.blocked ? muted(name ? t('safety.report.sentBlockName', { name }) : t('safety.report.sentBlockThey')) : null}
        <Button title={t('safety.done')} onPress={() => leave(false)} />
        {person && !person.blocked ? <Button title={name ? t('safety.blockName', { name }) : t('safety.blockThey')} variant="ghost" onPress={() => leave(true)} /> : null}
      </Sheet>
    </Screen>
  );
}
