// Mounted once (Gate): decides whether it is bedtime for ME and pushes it to the theme store.
import { useEffect, useState } from 'react';
import { bedtimeActive } from './bedtime';
import { useMyProfile } from './phase2Hooks';
import { setBedtimeActive, useBedtimePref } from '../theme/bedtimeStore';

export function useBedtimeSync(): void {
  const { data: profile } = useMyProfile();
  const pref = useBedtimePref();
  const [now, setNow] = useState(new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(t); }, []);
  const tz = profile?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  // A new profile starts as UTC with default sleep hours until About you saves the real zone, so wait for a name (QA-O36).
  const onboarded = !!profile?.display_name;
  const on = onboarded && bedtimeActive({ now, tz, start: profile?.sleep_start, end: profile?.sleep_end, pref });
  useEffect(() => { setBedtimeActive(on); }, [on]);
}
