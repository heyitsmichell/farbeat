// Sign-in buttons: Apple (black pill, iOS only), Google (white pill, official G), Continue with email, primary pill.
import React from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Mail } from 'lucide-react-native';
import { PressableScale } from '../ui';
import { useTheme } from '../theme/useTheme';
import { fonts, radii } from '../theme/tokens';
import { availableProviders, type ProviderOption } from '../lib/authProviders';

const APPLE_PATH = 'M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701';

export function AppleLogo({ size = 20, color }: { size?: number; color: string }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24"><Path d={APPLE_PATH} fill={color} /></Svg>;
}
export function GoogleG({ size = 20 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48">
      <Path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <Path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <Path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <Path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </Svg>
  );
}

const pill = { height: 54, borderRadius: radii.pill, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 20 } as const;

function Pill({ label, onPress, disabled, bg, fg, border, borderWidth = 0, icon, platformFont, busy }: { label: string; onPress: () => void; disabled?: boolean; bg: string; fg: string; border?: string; borderWidth?: number; icon?: React.ReactNode; platformFont?: boolean; busy?: boolean }) {
  return (
    <PressableScale onPress={onPress} disabled={disabled} accessibilityLabel={label} haptic containerStyle={{ marginVertical: 5 }}
      style={{ ...pill, backgroundColor: bg, borderColor: border, borderWidth, opacity: disabled && !busy ? 0.5 : 1 }}>
      {icon}
      <Text style={platformFont ? { color: fg, fontWeight: '600', fontSize: 16 } : { color: fg, fontFamily: fonts.bold, fontSize: 16 }}>{label}</Text>
    </PressableScale>
  );
}

/** Rose primary pill, 54 high. */
export function PrimaryPill({ title, onPress, disabled, busy }: { title: string; onPress: () => void; disabled?: boolean; busy?: boolean }) {
  const { c } = useTheme();
  return <Pill label={title} onPress={onPress} disabled={disabled} busy={busy} bg={c.primary} fg={c.onPrimary} />;
}

export function AppleButton({ label = 'Continue with Apple', onPress, disabled }: { label?: string; onPress: () => void; disabled?: boolean }) {
  const { mode } = useTheme();
  const light = mode === 'light'; // black pill on light looks; white pill with black text on dark looks
  const fg = light ? '#FFFFFF' : '#000000';
  return <Pill label={label} onPress={onPress} disabled={disabled} bg={light ? '#000000' : '#FFFFFF'} fg={fg} icon={<AppleLogo color={fg} />} />;
}

/** Google branding: white fill, 1px #747775 border, #1F1F1F text, in every look. */
export function GoogleButton({ label = 'Continue with Google', onPress, disabled }: { label?: string; onPress: () => void; disabled?: boolean }) {
  return <Pill label={label} onPress={onPress} disabled={disabled} bg="#FFFFFF" fg="#1F1F1F" border="#747775" borderWidth={1} icon={<GoogleG />} platformFont />;
}

/** White outlined pill, any label. */
export function SecondaryPill({ title, onPress, disabled }: { title: string; onPress: () => void; disabled?: boolean }) {
  const { c, mode } = useTheme();
  return <Pill label={title} onPress={onPress} disabled={disabled} bg={c.surface} fg={c.text} border={c.edgeRose} borderWidth={2} />;
}

export function EmailButton({ onPress, disabled }: { onPress: () => void; disabled?: boolean }) {
  const { c, mode } = useTheme();
  return <Pill label="Continue with email" onPress={onPress} disabled={disabled} bg={c.surface} fg={c.text} border={c.edgeRose} borderWidth={2} icon={<Mail size={20} color={c.primary} strokeWidth={2.2} />} />;
}

export const currentProviders = (): ProviderOption[] => availableProviders(Platform.OS, {
  EXPO_PUBLIC_AUTH_APPLE: process.env.EXPO_PUBLIC_AUTH_APPLE,
  EXPO_PUBLIC_AUTH_GOOGLE: process.env.EXPO_PUBLIC_AUTH_GOOGLE,
}, __DEV__);

/** The provider buttons that apply to this platform/build, in order (Apple first, same size as Google). */
export function ProviderButtons({ onPick, disabled, appleLabel, googleLabel }: { onPick: (o: ProviderOption) => void; disabled?: boolean; appleLabel?: string; googleLabel?: string }) {
  const options = currentProviders();
  return (
    <View>
      {options.map((o) => o.provider === 'apple'
        ? <AppleButton key="apple" disabled={disabled} label={appleLabel} onPress={() => onPick(o)} />
        : <GoogleButton key="google" disabled={disabled} label={googleLabel} onPress={() => onPick(o)} />)}
    </View>
  );
}

/** Plain text link (44 high target). */
export function TextLink({ label, onPress, muted, a11y }: { label: string; onPress: () => void; muted?: boolean; a11y?: string }) {
  const { c } = useTheme();
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={a11y ?? label} onPress={onPress} hitSlop={6} style={{ minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 }}>
      <Text style={{ color: muted ? c.textMuted : c.link, fontFamily: fonts.bold, fontSize: 16 }}>{label}</Text>
    </Pressable>
  );
}
