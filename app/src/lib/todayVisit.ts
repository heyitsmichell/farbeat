// Pure rules for what Today shows around a visit: together, soft landing, plan the next one, or the usual page.
import type { Visit, VisitData } from './visitApi';
import { instantToZoned, tripPhase, travelerOf, type Traveler } from './visitLogic';

export type TodayState = 'together' | 'landing' | 'next' | 'usual';

/** Same length as private.soft_landing_until in the visits migration. */
const LANDING_MS = 3 * 86_400_000;

const leaveOf = (v: Visit): Date | null => (v.leave_at ? new Date(v.leave_at) : null);

/** `data` is undefined while the visit is loading, or when it failed with nothing cached. */
export function todayState(data: VisitData | null | undefined, now: Date): TodayState {
  if (!data) return 'usual';
  const { visit } = data;
  if (visit && tripPhase(now, new Date(visit.arrive_at), leaveOf(visit)) === 'together') return 'together';
  if (softLanding(data, now)) return 'landing';
  if (!visit && data.last_visit) return 'next';
  return 'usual';
}

function softLanding(data: VisitData, now: Date): boolean {
  const at = now.getTime();
  if (data.soft_landing_until && Date.parse(data.soft_landing_until) > at) return true;
  // The visit can end while the screen is open, before the server has been asked again.
  if (!data.visit?.leave_at) return false;
  const left = Date.parse(data.visit.leave_at);
  return left <= at && left + LANDING_MS > at;
}

/** An open visit that has not started yet. Its countdown stays, and there is nothing new to plan. */
export function plannedAhead(data: VisitData | null | undefined, now: Date): boolean {
  const visit = data?.visit;
  return !!visit && Date.parse(visit.arrive_at) > now.getTime();
}

/** The partner's weather describes the visit only when I travel to where they live. */
export function partnerWeatherFits(visit: Visit, myId: string, partnerTz: string | null | undefined): boolean {
  if (travelerOf(visit.traveler_id, myId) !== 'me') return false;
  return !visit.place_tz || visit.place_tz === partnerTz;
}

/** The place under the partner's sky: the visit's city only while they are there (we are together, or I travel to
 *  them), otherwise the one from their time zone, which always fits the time shown. */
export function partnerPlace({ traveler, together, destination, zone }: {
  traveler: Traveler | null; together: boolean; destination?: string | null; zone: string;
}): string {
  return ((together || traveler === 'me') && destination) || zone;
}

/** The one rule for the partner's sky: their saved home weather goes with the name under it. While we are together, or
 *  when the visit's city is named, it has to pass partnerWeatherFits; otherwise the name is their home zone's. */
export function skyWeatherFits({ visit, together, traveler, destination, myId, partnerTz }: {
  visit: Visit | null | undefined; together: boolean; traveler: Traveler | null; destination?: string | null;
  myId: string; partnerTz: string | null | undefined;
}): boolean {
  if (!visit || !(together || (traveler === 'me' && destination))) return true;
  return partnerWeatherFits(visit, myId, partnerTz);
}

export type PlaceSky = 'dawn' | 'day' | 'night';

/** The look of the shared sky, by the clock at the place. */
export function placeSky(now: Date, tz: string): PlaceSky {
  const { hour } = instantToZoned(now, tz);
  if (hour >= 20 || hour < 5) return 'night';
  return hour < 7 ? 'dawn' : 'day';
}
