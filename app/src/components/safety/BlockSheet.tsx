// "Block Mika?": what happens, then Block. Shared by the safety page and the page after a partner leaves.
import { useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { Button, PressableScale } from '../../ui';
import { useT } from '../../i18n';
import { friendlyError } from '../../lib/errors';
import { blockPerson, type SafetyPerson } from '../../lib/safetyApi';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii, spacing } from '../../theme/tokens';
import { ErrorLine } from '../dates/live/Bits';
import { Sheet } from '../visit/Sheet';

export function BlockSheet({ visible, person, onClose, onBlocked }: { visible: boolean; person: SafetyPerson | null; onClose: () => void; onBlocked: () => void }) {
  const { c } = useTheme();
  const t = useT();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const blocked = useRef(false);
  const name = person?.name ?? null;
  const points = person?.stillPaired
    ? [t('safety.block.closes'), t('safety.block.pairing'), name ? t('safety.block.toldName', { name }) : t('safety.block.toldThey'), t('safety.block.memories')]
    : [t('safety.block.pairing'), t('safety.block.toldEnded')];
  const close = () => { if (busy) return; setErr(null); onClose(); };
  const go = async () => {
    if (!person || busy) return;
    setBusy(true); setErr(null);
    try {
      await blockPerson(qc, person.coupleId, person.stillPaired);
      // The page changes once the sheet has slid away, or it would freeze halfway.
      blocked.current = true;
      onClose();
    } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  };
  return (
    <Sheet visible={visible} title={name ? t('safety.block.titleName', { name }) : t('safety.block.titleThey')} onClose={close}
      onClosed={() => { if (!blocked.current) return; blocked.current = false; onBlocked(); }}>
      <View style={{ gap: spacing.sm }}>
        {points.map((p) => (
          <View key={p} style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, marginTop: 8, backgroundColor: c.primary }} />
            <Text maxFontSizeMultiplier={1.8} style={{ flex: 1, fontFamily: fonts.medium, fontSize: 15, lineHeight: 22, color: c.text }}>{p}</Text>
          </View>
        ))}
      </View>
      <ErrorLine text={err} />
      <PressableScale onPress={() => void go()} disabled={busy} haptic accessibilityLabel={t('safety.block.confirm')}
        style={{ minHeight: 52, borderRadius: radii.pill, backgroundColor: c.danger, alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.6 : 1 }}>
        <Text maxFontSizeMultiplier={1.6} style={{ fontFamily: fonts.bold, fontSize: 16, color: c.onPrimary }}>{busy ? t('safety.block.blocking') : t('safety.block.confirm')}</Text>
      </PressableScale>
      <Button title={t('safety.notNow')} variant="ghost" onPress={close} disabled={busy} />
    </Sheet>
  );
}
