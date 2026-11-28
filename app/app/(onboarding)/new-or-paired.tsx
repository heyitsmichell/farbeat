import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Screen } from '../../src/ui';
import { Mochi } from '../../src/components/Mochi';
import { AuthBody, AuthTitle } from '../../src/components/AuthBits';
import { PrimaryPill, SecondaryPill } from '../../src/components/AuthButtons';
import { setNewSpaceAck } from '../../src/lib/authFlow';
import { signOutEverywhere } from '../../src/lib/signOut';

export default function NewOrPaired() {
  const router = useRouter();
  const another = async () => {
    await signOutEverywhere(); // the gate then lands on Log in (this install has already seen the welcome)
    router.replace('/(onboarding)/log-in' as never);
  };
  return (
    <Screen style={{ paddingHorizontal: 24 }}>
      <View style={{ flex: 1, justifyContent: 'center', gap: 16 }}>
        <View style={{ alignItems: 'center' }}><Mochi mood="happy" color="#DCCBFF" size={96} /></View>
        <AuthTitle>New here, or already paired?</AuthTitle>
        <AuthBody>You used Apple with a hidden email, so we could not match it to an existing space. If you and your person already use Farbeat, sign in the way you did before, then add Apple in Settings.</AuthBody>
        <View>
          <SecondaryPill title="Sign in another way" onPress={another} />
          <PrimaryPill title="Start a new space" onPress={() => { setNewSpaceAck(true); router.replace('/(onboarding)/about-you' as never); }} />
        </View>
        <AuthBody style={{ fontSize: 14 }}>Starting a new space never touches an old one. You can connect sign-in methods any time.</AuthBody>
      </View>
    </Screen>
  );
}
