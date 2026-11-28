// Deep link farbeat://visit (also the Live Activity url)
import { useEffect, useState } from 'react';
import { placeFromTz } from '../src/lib/place';
import { useMyCouple } from '../src/lib/AppProvider';
import { Card, H1, Screen } from '../src/ui';
import { BackRow } from '../src/components/PlaceholderScreen';
import { ReunionCountdown } from '../src/components/ReunionCountdown';

export default function Visit() {
  const { data: pair } = useMyCouple();
  const [now, setNow] = useState(new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(t); }, []);
  const at = pair?.couple.next_visit_at ? new Date(pair.couple.next_visit_at) : null;
  const tz = (z?: string | null) => placeFromTz(z);
  return (
    <Screen>
      <BackRow />
      <H1>{pair?.couple.reunion_title ?? 'Next visit'}</H1>
      <Card>
        <ReunionCountdown now={now} visit={at} startedAt={pair?.couple.countdown_started_at}
          from={pair?.couple.origin_city ?? tz(Intl.DateTimeFormat().resolvedOptions().timeZone) ?? 'You'}
          to={pair?.couple.destination_city ?? tz(pair?.partner?.timezone)}
          dateLabel={at ? at.toLocaleDateString('en', { month: 'short', day: 'numeric' }) : undefined} />
      </Card>
    </Screen>
  );
}
