// One-time bottom sheet asking for notification permission. Global host: mounted once from Gate (app/_layout.tsx).
// Appears once per install, only for a paired user resting on Today, never over onboarding, paywall or a live moment.
import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useRouter, useSegments } from 'expo-router';
import { Check } from 'lucide-react-native';
import { Mochi } from './Mochi';
import { Button } from '../ui';
import { SheetModal } from './SheetModal';
import { useTheme } from '../theme/useTheme';
import { fonts, radii, spacing } from '../theme/tokens';
import { prefs as kv } from '../lib/mmkv';
import { useAuth, useMyCouple } from '../lib/AppProvider';
import { useIsLive } from '../lib/pro';
import { getNotificationStatus, requestNotifications, type NotifStatus } from '../lib/notifications';
import { PROMPT_SHOWN_KEY, promptCopy, shouldShowNotificationsPrompt } from '../lib/notificationsLogic';
import { useMochiColours } from '../lib/mochiColours';

const wasShown = () => { try { return kv.getBool(PROMPT_SHOWN_KEY) === true; } catch { return false; } };
export const markShown = () => { try { kv.set(PROMPT_SHOWN_KEY, true); } catch { /* best effort */ } };

export function NotificationsPrompt() {
  const { me: mochiMe, them: mochiThem, meWear, themWear } = useMochiColours();
  const { c } = useTheme();
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const router = useRouter();
  const segments = useSegments() as string[];
  const live = useIsLive();
  const [status, setStatus] = useState<NotifStatus | null>(null);
  const [shown, setShown] = useState(wasShown);
  const [phase, setPhase] = useState<'ask' | 'yes' | 'no'>('ask');
  const [open, setOpen] = useState(false);

  const onToday = segments[0] === '(tabs)' && (!segments[1] || segments[1] === 'index');
  const paired = pair?.couple.status === 'active';
  // Read again each time Today is reached: the question may have been answered on the waiting page since mount.
  const reached = paired && onToday;
  useEffect(() => {
    setStatus(null);
    if (!session || !reached) return;
    let alive = true;
    setShown((s) => s || wasShown());
    void getNotificationStatus().then((s) => { if (alive) setStatus(s); });
    return () => { alive = false; };
  }, [session?.user.id, reached]);
  const eligible = shouldShowNotificationsPrompt({
    status, alreadyShown: shown, paired, onToday, live, busyScreen: false,
  });
  useEffect(() => { if (eligible && !open) setOpen(true); }, [eligible, open]);

  // The page only changes once the sheet has gone (QA-P1-179).
  const toOff = useRef(false);
  const onClosed = () => { if (!toOff.current) return; toOff.current = false; router.push('/notifications-off'); };

  const partner = pair?.partner?.display_name?.trim() || 'your person';
  const choose = async (yes: boolean) => {
    markShown(); setShown(true);
    if (yes) { const s = await requestNotifications(); if (s === 'granted') setPhase('yes'); else { toOff.current = true; setOpen(false); setPhase('ask'); } }
    else setPhase('no');
  };
  const close = () => { markShown(); setShown(true); setOpen(false); setPhase('ask'); };

  return (
    <SheetModal visible={open} onClose={close} onClosed={onClosed} scrimCloses={false}>
        <View accessibilityViewIsModal style={{ backgroundColor: c.bg, borderTopLeftRadius: radii.hero, borderTopRightRadius: radii.hero, padding: spacing.xl, paddingBottom: spacing.xxl, gap: spacing.md }}>
          {phase === 'ask' ? (
            <>
              <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-end', gap: spacing.sm }}>
                <Mochi mood="hug" color={mochiThem} wear={themWear} size={92} />
                <Mochi mood="happy" color={mochiMe} wear={meWear} size={92} />
              </View>
              <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 26, lineHeight: 32, color: c.text, textAlign: 'center' }}>{promptCopy.title(partner)}</Text>
              <Text style={{ fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: c.textMuted, textAlign: 'center' }}>{promptCopy.body}</Text>
              <View style={{ backgroundColor: c.surface, borderRadius: radii.card, padding: spacing.lg, gap: spacing.md }}>
                {promptCopy.checks.map((line) => (
                  <View key={line} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                    <Check size={18} color={c.success} strokeWidth={2.8} />
                    <Text style={{ flex: 1, fontFamily: fonts.medium, fontSize: 14, color: c.text }}>{line}</Text>
                  </View>
                ))}
              </View>
              <Button title={promptCopy.yes} onPress={() => void choose(true)} />
              <Button title={promptCopy.no} variant="ghost" onPress={() => void choose(false)} />
            </>
          ) : (
            <Pressable accessible={false} onPress={close} style={{ alignItems: 'center', gap: spacing.md, paddingVertical: spacing.lg }}>
              <Mochi mood="happy" color="#DCCBFF" size={84} />
              <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.display, fontSize: 24, color: c.text, textAlign: 'center' }}>{phase === 'yes' ? promptCopy.doneYes.title : promptCopy.doneNo.title}</Text>
              <Text style={{ fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: c.textMuted, textAlign: 'center' }}>{phase === 'yes' ? promptCopy.doneYes.body(partner) : promptCopy.doneNo.body}</Text>
              <Button title="Done" onPress={close} />
            </Pressable>
          )}
        </View>
    </SheetModal>
  );
}
