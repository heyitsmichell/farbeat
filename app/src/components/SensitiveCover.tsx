// What stands in the place of a received picture or video the phone finds sensitive. Figma 264:885.
import { Image, Linking, Text, View, type ImageProps } from 'react-native';
import { useRouter } from 'expo-router';
import { EyeOff } from 'lucide-react-native';
import { useT } from '../i18n';
import { useMyCouple } from '../lib/AppProvider';
import { sensitive, useCheckedMedia, useSensitiveVersion } from '../lib/useSensitive';
import { useTheme } from '../theme/useTheme';
import { fonts, radii, spacing } from '../theme/tokens';
import { Button } from '../ui';
import { LinkButton } from './dates/live/Bits';
import { DARK } from './video/Dark';

export const HELP_URL = 'https://support.apple.com/105069';

/** Read aloud for a covered thing. */
export function useCoveredLabel(video?: boolean): string {
  const t = useT();
  const name = useMyCouple().data?.partner?.display_name || t('sensitive.them');
  return t(video ? 'sensitive.videoLabel' : 'sensitive.photoLabel', { name });
}

/** For a parent whose own label would hide the cover's. Reads what is known; it never starts a check. */
export function useCoveredState() {
  useSensitiveVersion();
  const words = useCoveredLabel();
  const covered = (path: string | null | undefined) => !!path && sensitive.state(path) === 'covered';
  return { covered, label: (path: string | null | undefined, normal: string, title?: string | null) => (covered(path) ? (title ? `${words} ${title}` : words) : normal) };
}

type Props = { size: 'video' | 'photo' | 'small'; canShow?: boolean; onShow?: () => void };
export function SensitiveCover({ size, canShow, onShow }: Props) {
  const t = useT();
  const { c } = useTheme();
  const router = useRouter();
  const label = useCoveredLabel(size === 'video');
  const dark = size === 'video'; // the player is dark in every look
  if (size === 'small') {
    return (
      <View accessible accessibilityRole="image" accessibilityLabel={label} style={{ width: '100%', height: '100%', backgroundColor: c.lavenderTint, alignItems: 'center', justifyContent: 'center' }}>
        <EyeOff size={20} color={c.text} strokeWidth={2.2} />
      </View>
    );
  }
  const ink = dark ? DARK.text : c.text;
  return (
    <View style={{ alignSelf: 'stretch', flexGrow: 1, borderRadius: radii.card, backgroundColor: dark ? DARK.button : c.lavenderTint, alignItems: 'center', justifyContent: 'center', gap: spacing.sm, padding: spacing.lg }}>
      <View accessible accessibilityLabel={label} style={{ alignItems: 'center', gap: spacing.sm }}>
        <EyeOff size={32} color={dark ? '#FFE3A0' : c.text} strokeWidth={2.2} />
        <Text maxFontSizeMultiplier={1.4} style={{ fontFamily: fonts.display, fontSize: 24, lineHeight: 32, color: ink, textAlign: 'center' }}>{t('sensitive.title')}</Text>
        <Text maxFontSizeMultiplier={1.8} style={{ fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, color: ink, textAlign: 'center' }}>{t('sensitive.body')}</Text>
      </View>
      {/* In the player the buttons sit under the picture (VideoCoverChoices). */}
      {dark ? null : (
        <View style={{ alignSelf: 'stretch', alignItems: 'center' }}>
          <View style={{ alignSelf: 'stretch' }}>
            {canShow ? <Button title={t('sensitive.show')} variant="ghost" onPress={() => onShow?.()} />
              : <Button title={t('sensitive.help')} variant="ghost" onPress={() => void Linking.openURL(HELP_URL).catch(() => {})} />}
          </View>
          <LinkButton title={t('sensitive.report')} onPress={() => router.push('/safety' as never)} />
        </View>
      )}
    </View>
  );
}

type PartnerImageProps = Omit<ImageProps, 'source'> & { path: string | null | undefined; url: string | null | undefined; fallback?: React.ReactNode };
/** A small picture that may come from the partner. Covered or still being checked, the picture is not mounted at all. */
export function PartnerImage({ path, url, fallback = null, ...image }: PartnerImageProps) {
  const m = useCheckedMedia(path, url);
  if (m.state === 'covered') return <SensitiveCover size="small" />;
  return m.uri ? <Image {...image} source={{ uri: m.uri }} /> : <>{fallback}</>;
}

