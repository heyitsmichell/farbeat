import { ErrorScreen } from '../src/components/ErrorScreen';

export default function Maintenance({ message, onRetry, busy }: { message?: string | null; onRetry?: () => void; busy?: boolean }) {
  return (
    <ErrorScreen mood="sleeping" title="Farbeat is down for a moment"
      body={message || "We're tidying up and will be back very soon."}
      note="Everything you made is safe. What's already on your phone is still there to read."
      primary={{ title: busy ? 'Checking…' : 'Try again', disabled: busy || !onRetry, onPress: () => onRetry?.() }} />
  );
}
