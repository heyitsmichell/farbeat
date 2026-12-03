import { ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { H1, IconButton, Screen } from '../../src/ui';
import { ProfileForm } from '../../src/components/ProfileForm';
import { useT } from '../../src/i18n';

export default function SettingsProfile() {
  const router = useRouter();
  const t = useT();
  return (
    <Screen>
      <View style={{ alignItems: 'flex-start' }}><IconButton icon={ChevronLeft} label={t('common.back')} onPress={() => router.back()} /></View>
      <ScrollView keyboardShouldPersistTaps="handled">
        <H1>{t('settings.profile.title')}</H1>
        <ProfileForm submitLabel={t('common.save')} onSaved={() => router.back()} />
      </ScrollView>
    </Screen>
  );
}
