// Deep link farbeat://prompt/today
import { ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { useAuth, useMyCouple } from '../../src/lib/AppProvider';
import { KeyboardAvoid } from '../../src/components/KeyboardAvoid';
import { PromptCard } from '../../src/components/PromptCard';
import { Body, IconButton, Screen } from '../../src/ui';
import { useTheme } from '../../src/theme/useTheme';
import { fonts } from '../../src/theme/tokens';

export default function PromptToday() {
  const { c } = useTheme();
  const router = useRouter();
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const day = new Date().toLocaleDateString('en', { weekday: 'long' });
  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
        <IconButton icon={ChevronLeft} label="Back to Today" onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))} />
        <View style={{ backgroundColor: c.surface, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: c.textMuted }}>{day}</Text>
        </View>
      </View>
      <KeyboardAvoid behavior="padding" style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled">
          {pair && session
            ? <PromptCard couple={pair.couple} userId={session.user.id} partnerName={pair.partner?.display_name ?? undefined} partner={pair.partner} />
            : <Body muted>Pair up to see today’s question.</Body>}
        </ScrollView>
      </KeyboardAvoid>
    </Screen>
  );
}
