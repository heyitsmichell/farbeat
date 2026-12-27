import { ScrollView } from 'react-native';
import { Body, H1, Screen } from '../../src/ui';
import { ProfileForm } from '../../src/components/ProfileForm';
import { KeyboardAvoid } from '../../src/components/KeyboardAvoid';

// No navigation on save: the root Gate sees the updated profile and routes to pairing or Today.
export default function AboutYou() {
  return (
    <Screen>
      <KeyboardAvoid behavior="padding" style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled">
          <H1>A little about you</H1>
          <Body muted>Just enough for your person to feel close, and for us to stay quiet while you sleep.</Body>
          <ProfileForm submitLabel="Continue" askCity />
        </ScrollView>
      </KeyboardAvoid>
    </Screen>
  );
}
