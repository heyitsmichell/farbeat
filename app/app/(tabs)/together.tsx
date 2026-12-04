// Together hub: call window, movie night, soundtrack, study room, mission, ritual, touches, guess, sleep together, morning voice, doodles.
import { Screen } from '../../src/ui';
import { TogetherHub } from '../../src/components/TogetherHub';

export default function Together() {
  return (
    <Screen tabbed style={{ padding: 0 }}>
      <TogetherHub />
    </Screen>
  );
}
