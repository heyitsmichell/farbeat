import { ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Body, Card, H1, Screen } from '../src/ui';
import { Mochi } from '../src/components/Mochi';
import { PrimaryPill, SecondaryPill } from '../src/components/AuthButtons';
import { deletionDate, markEndedSeen, useEndedCouple } from '../src/lib/unpairApi';
import { spacing } from '../src/theme/tokens';

export default function PartnerLeft() {
  const router = useRouter();
  const { ended } = useEndedCouple();
  const name = ended?.partner_name || 'Your person';
  const until = ended ? deletionDate(ended.archived_at).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) : 'the end of 30 days';
  const done = (to: string) => { if (ended) markEndedSeen(ended.couple_id); router.replace(to as never); };
  return (
    <Screen style={{ paddingHorizontal: 24 }}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', gap: spacing.md, paddingVertical: spacing.xl }}>
        <View style={{ alignItems: 'center' }}><Mochi mood="sleeping" color="#DCCBFF" size={96} /></View>
        <H1 style={{ textAlign: 'center' }}>{`${name} has left your shared space`}</H1>
        <Body muted style={{ textAlign: 'center' }}>That can be a lot. Take your time. This is what stays with you.</Body>
        <Card quiet style={{ gap: 10 }}>
          <Body>Your own notes</Body>
          <Body>The letters you wrote</Body>
          <Body>{`Shared memories, until ${until}`}</Body>
        </Card>
        <View>
          <PrimaryPill title="Start a new space" onPress={() => done('/(onboarding)/pair')} />
          <SecondaryPill title="Not now" onPress={() => done('/(onboarding)/pair')} />
        </View>
      </ScrollView>
    </Screen>
  );
}
