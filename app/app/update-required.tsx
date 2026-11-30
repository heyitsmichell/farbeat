import { ErrorScreen } from '../src/components/ErrorScreen';
import { openStore } from '../src/lib/appStatus';

/** No way past this one: the app version is too old to talk to Farbeat safely. */
export default function UpdateRequired() {
  return (
    <ErrorScreen mood="happy" title="Time for an update"
      body="This version of Farbeat is a little too old to keep going. Update and everything will be right where you left it."
      note="Your letters and memories are safe."
      primary={{ title: 'Update', onPress: () => void openStore() }} />
  );
}
