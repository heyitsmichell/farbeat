import { ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { H1, IconButton, Screen } from '../../src/ui';
import { ProfileForm } from '../../src/components/ProfileForm';

export default function SettingsProfile() {
  const router = useRouter();
  return (
    <Screen>
      <View style={{ alignItems: 'flex-start' }}><IconButton icon={ChevronLeft} label="Back" onPress={() => router.back()} /></View>
      <ScrollView keyboardShouldPersistTaps="handled">
        <H1>You</H1>
        <ProfileForm submitLabel="Save" onSaved={() => router.back()} />
      </ScrollView>
    </Screen>
  );
}
