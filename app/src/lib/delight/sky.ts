// Partner's sky (F3, ADR-017): pure NOAA solar-elevation approximation. No network.

export type SkyPhase = 'dawn' | 'day' | 'dusk' | 'night';
export type SkyCondition = 'clear' | 'cloudy' | 'rain' | 'snow' | 'storm' | 'fog';

export const SKY_PHASES: SkyPhase[] = ['dawn', 'day', 'dusk', 'night'];
export const SKY_CONDITIONS: SkyCondition[] = ['clear', 'cloudy', 'rain', 'snow', 'storm', 'fog'];

const RAD = Math.PI / 180;

/** Solar elevation in degrees (geometric, no refraction) at lat/lon (deg, east +) for instant `at`. */
export function solarElevation(lat: number, lon: number, at: Date): number {
  const jd = at.getTime() / 86_400_000 + 2440587.5;
  const t = (jd - 2451545.0) / 36525.0;
  const l0 = (280.46646 + t * (36000.76983 + t * 0.0003032)) % 360;
  const m = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const mr = m * RAD;
  const c =
    Math.sin(mr) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
    Math.sin(2 * mr) * (0.019993 - 0.000101 * t) +
    Math.sin(3 * mr) * 0.000289;
  const trueLong = l0 + c;
  const omega = 125.04 - 1934.136 * t;
  const appLong = trueLong - 0.00569 - 0.00478 * Math.sin(omega * RAD);
  const eps0 = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos(omega * RAD);
  const decl = Math.asin(Math.sin(eps * RAD) * Math.sin(appLong * RAD));
  const y = Math.tan((eps * RAD) / 2) ** 2;
  const l0r = l0 * RAD;
  const eqTime =
    4 *
    (y * Math.sin(2 * l0r) -
      2 * e * Math.sin(mr) +
      4 * e * y * Math.sin(mr) * Math.cos(2 * l0r) -
      0.5 * y * y * Math.sin(4 * l0r) -
      1.25 * e * e * Math.sin(2 * mr)) /
    RAD;
  const minutesUtc = at.getUTCHours() * 60 + at.getUTCMinutes() + at.getUTCSeconds() / 60 + at.getUTCMilliseconds() / 60000;
  const tst = (((minutesUtc + eqTime + 4 * lon) % 1440) + 1440) % 1440;
  const ha = (tst / 4 - 180) * RAD;
  const latr = lat * RAD;
  const cosZ = Math.sin(latr) * Math.sin(decl) + Math.cos(latr) * Math.cos(decl) * Math.cos(ha);
  return 90 - Math.acos(Math.min(1, Math.max(-1, cosZ))) / RAD;
}

/** dawn: -6..+6 rising; day: >6; dusk: +6..-6 setting; night: < -6. */
export function skyPhase(lat: number, lon: number, at: Date): SkyPhase {
  const el = solarElevation(lat, lon, at);
  if (el > 6) return 'day';
  if (el < -6) return 'night';
  const later = solarElevation(lat, lon, new Date(at.getTime() + 10 * 60_000));
  return later >= el ? 'dawn' : 'dusk';
}

/** For a partner who hasn't set a city: a rough phase from their own clock, so 9 pm never looks sunny (QA-P2-178). */
export function skyPhaseByClock(minutesOfDay: number): SkyPhase {
  if (minutesOfDay < 6 * 60 || minutesOfDay >= 19 * 60) return 'night';
  if (minutesOfDay < 7 * 60) return 'dawn';
  return minutesOfDay < 18 * 60 ? 'day' : 'dusk';
}
/** Asset key (file stem in assets/delight/sky). Unknown conditions fall back to clear. */
export function skyAsset(phase: SkyPhase, condition: string | null | undefined): string {
  const cond = (SKY_CONDITIONS as string[]).includes(condition ?? '') ? (condition as SkyCondition) : 'clear';
  return `sky-${phase}-${cond}`;
}

/** Instants within [from, from+hours] where the phase changes (scan at 5 min). Used for iOS timeline entries. */
export function phaseBoundaries(lat: number, lon: number, from: Date, hours = 24): Date[] {
  const out: Date[] = [];
  const step = 5 * 60_000;
  let prev = skyPhase(lat, lon, from);
  for (let t = from.getTime() + step; t <= from.getTime() + hours * 3_600_000; t += step) {
    const p = skyPhase(lat, lon, new Date(t));
    if (p !== prev) { out.push(new Date(t)); prev = p; }
  }
  return out;
}
