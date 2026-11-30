// Full-screen system states (error boundary, update required, maintenance, restore results) plus the soft "update available" sheet.
// Self-contained on purpose: only theme + ui, no data providers, so it still renders after a crash.
import type { ReactNode } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { Button, Screen } from '../ui';
import { Mochi } from './Mochi';
import { useTheme } from '../theme/useTheme';
import { fonts, radii, spacing } from '../theme/tokens';
import type { Mood } from '../theme/tokens';

export type ScreenAction = { title: string; onPress: () => void; disabled?: boolean };

export function ErrorScreen({ title, body, note, footnote, mood = 'sleeping', primary, secondary, children }: {
  title: string; body: string; note?: string; footnote?: string; mood?: Mood;
  primary?: ScreenAction; secondary?: ScreenAction; children?: ReactNode;
}) {
  const { c } = useTheme();
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, paddingHorizontal: spacing.xl, paddingVertical: spacing.xl }}>
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"><Mochi mood={mood} size={110} /></View>
        <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 26, color: c.text, textAlign: 'center' }}>{title}</Text>
        <Text style={{ fontFamily: fonts.medium, fontSize: 16, color: c.text, textAlign: 'center' }}>{body}</Text>
        {note ? <Text style={{ fontFamily: fonts.semibold, fontSize: 15, color: c.textMuted, textAlign: 'center' }}>{note}</Text> : null}
        {children}
        <View style={{ alignSelf: 'stretch', marginTop: spacing.md }}>
          {primary ? <Button title={primary.title} onPress={primary.onPress} disabled={primary.disabled} /> : null}
          {secondary ? <Button title={secondary.title} variant="ghost" onPress={secondary.onPress} disabled={secondary.disabled} /> : null}
        </View>
        {footnote ? <Text selectable style={{ fontFamily: fonts.medium, fontSize: 12, color: c.textMuted, textAlign: 'center' }}>{footnote}</Text> : null}
      </ScrollView>
    </Screen>
  );
}

/** Soft bottom sheet: a newer version exists. "Later" is always available. */
export function UpdateAvailableSheet({ visible, onUpdate, onLater }: { visible: boolean; onUpdate: () => void; onLater: () => void }) {
  const { c } = useTheme();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onLater} statusBarTranslucent navigationBarTranslucent>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable accessibilityLabel="Later" accessibilityRole="button" onPress={onLater} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(59,42,47,0.45)' }} />
        <View accessibilityViewIsModal style={{ backgroundColor: c.surface, borderTopLeftRadius: radii.hero, borderTopRightRadius: radii.hero, padding: spacing.xl, gap: spacing.md, alignItems: 'center' }}>
          <Mochi mood="happy" size={80} />
          <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 22, color: c.text, textAlign: 'center' }}>A little update is ready</Text>
          <Text style={{ fontFamily: fonts.medium, fontSize: 15, color: c.textMuted, textAlign: 'center' }}>Small fixes and gentle improvements. It only takes a moment.</Text>
          <View style={{ alignSelf: 'stretch' }}>
            <Button title="Update" onPress={onUpdate} />
            <Button title="Later" variant="ghost" onPress={onLater} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

export type RestoreView = 'idle' | 'checking' | 'found' | 'none' | 'error';

/** Restore purchases progress and result card (paywall and Settings > Farbeat Pro). Renders nothing when idle. */
export function RestoreResultCard({ view, unavailableCopy, onDone, onRetry, onSeePlans, onHelp }: {
  view: RestoreView; unavailableCopy?: string | null;
  onDone: () => void; onRetry: () => void; onSeePlans?: () => void; onHelp: () => void;
}) {
  const { c } = useTheme();
  if (view === 'idle') return null;
  const tint = view === 'found' ? c.mintTint : view === 'error' ? c.blushTint : c.lavenderTint;
  const head = (t: string) => <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 20, color: c.text }}>{t}</Text>;
  const line = (t: string) => <Text style={{ fontFamily: fonts.medium, fontSize: 15, color: c.text }}>{t}</Text>;
  return (
    <View accessibilityLiveRegion="polite" style={{ backgroundColor: tint, borderRadius: radii.card ?? 20, padding: spacing.lg, gap: spacing.sm, marginVertical: spacing.sm }}>
      {view === 'checking' ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <ActivityIndicator color={c.text} />
          <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.text }}>Checking your purchases…</Text>
        </View>
      ) : null}
      {view === 'found' ? (<>{head('Welcome back to Farbeat Pro')}{line('We found your purchase. Pro is switching on for both of you.')}<Button title="Done" onPress={onDone} /></>) : null}
      {view === 'none' ? (<>
        {head('Nothing to restore yet')}
        {line('Make sure you are signed in to the same App Store or Google Play account you bought with. Then give it another go.')}
        <Button title="Try again" onPress={onRetry} />
        {onSeePlans ? <Button title="See plans" variant="ghost" onPress={onSeePlans} /> : null}
      </>) : null}
      {view === 'error' ? (<>
        {head("We couldn't reach the store")}
        {line(unavailableCopy ?? 'Check your connection and try again. Nothing has changed on your account.')}
        <Button title="Try again" onPress={onRetry} />
        <Pressable accessibilityRole="link" accessibilityLabel="Get help" onPress={onHelp} style={{ minHeight: 44, justifyContent: 'center', alignItems: 'center' }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: c.link }}>Still stuck? Get help</Text>
        </Pressable>
      </>) : null}
    </View>
  );
}
