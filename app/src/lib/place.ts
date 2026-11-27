/** Human place name from an IANA zone ("Europe/Lisbon" -> "Lisbon", "America/New_York" -> "New York").
 *  Generic zones (GMT, UTC, Etc/*, single-segment) have no city -> '' so callers can fall back ("You", "Your person"). */
export function placeFromTz(tz?: string | null): string {
  if (!tz || !tz.includes('/') || /^(Etc|SystemV)\//i.test(tz)) return '';
  const last = tz.split('/').pop() ?? '';
  if (/^(GMT|UTC|UCT|Zulu|Universal)/i.test(last)) return '';
  return last.replace(/_/g, ' ');
}
