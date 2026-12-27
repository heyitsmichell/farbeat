import { ScrollView, View } from 'react-native';
import { ChevronLeft } from 'lucide-react-native';
import { H1, IconButton, Screen } from '../../src/ui';
import { ProfileForm } from '../../src/components/ProfileForm';
import { KeyboardAvoid } from '../../src/components/KeyboardAvoid';
import { useT } from '../../src/i18n';
import { goBack } from '../../src/lib/goBack';

export default function SettingsProfile() {
  const t = useT();
  return (
    <Screen>
      <View style={{ alignItems: 'flex-start' }}><IconButton icon={ChevronLeft} label={t('common.back')} onPress={() => goBack()} /></View>
      <KeyboardAvoid behavior="padding" style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled">
          <H1>{t('settings.profile.title')}</H1>
          <ProfileForm submitLabel={t('common.save')} onSaved={() => goBack()} keepTimezone />
        </ScrollView>
      </KeyboardAvoid>
    </Screen>
  );
}
