// Pure helpers for the visit screens. DateParts / VisitParts are wall-clock values; the zone they belong to
// is always passed alongside, and they only become an instant through zonedToInstant.
import { tzOffsetMinutes } from './time';
import type { TFn } from '../i18n/types';
export type DateParts = { y: number; m: number; d: number }; // m is 1..12
export type VisitParts = DateParts & { hour: number; minute: number };

export const TITLE_MAX = 60;
export const DEFAULT_HOUR = 12;
export const MAX_YEARS_AHEAD = 10;
export const MAX_STAY_DAYS = 366;
export const PLACE_MAX = 80;
export const NOTE_MAX = 200;
export const IDEA_MAX = 120;

export const daysInMonth = (y: number, m: number): number => new Date(y, m, 0).getDate();

export function datePartsOf(d: Date): DateParts { return { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() }; }

/** Step one field of the date by one using real calendar arithmetic: days carry into the next or previous month,
 *  months carry the year, and the day is clamped to the target month's length when stepping months or years. */
export function stepDateField(p: DateParts, field: 'm' | 'd' | 'y', dir: 1 | -1): DateParts {
  if (field === 'd') return datePartsOf(new Date(p.y, p.m - 1, p.d + dir, 12));
  const first = new Date(p.y + (field === 'y' ? dir : 0), p.m - 1 + (field === 'm' ? dir : 0), 1, 12);
  const y = first.getFullYear(); const m = first.getMonth() + 1;
  return { y, m, d: Math.min(p.d, daysInMonth(y, m)) };
}

/** Move a date later by whole days and/or months (months clamp to the target month's length). */
export function shiftDate(p: DateParts, by: { days?: number; months?: number }): DateParts {
  const first = new Date(p.y, p.m - 1 + (by.months ?? 0), 1, 12);
  const y = first.getFullYear(); const m = first.getMonth() + 1;
  return datePartsOf(new Date(y, m - 1, Math.min(p.d, daysInMonth(y, m)) + (by.days ?? 0), 12));
}

/** Trimmed title (collapsed spaces, max 60 chars); empty means no title. */
export function cleanTitle(raw: string): string | null {
  const t = raw.replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX).trim();
  return t ? t : null;
}

// ---- zoned wall time

const DAY_MS = 86_400_000;
const utcOfParts = (p: VisitParts) => Date.UTC(p.y, p.m - 1, p.d, p.hour, p.minute);

/** Wall clock in `tz` at instant `at`. */
export function instantToZoned(at: Date, tz: string): VisitParts {
  const w = new Date(Math.floor(at.getTime() / 60_000) * 60_000 + tzOffsetMinutes(at, tz) * 60_000);
  return { y: w.getUTCFullYear(), m: w.getUTCMonth() + 1, d: w.getUTCDate(), hour: w.getUTCHours(), minute: w.getUTCMinutes() };
}

/** Instant for a wall time in `tz`. A time skipped by a clock change moves forward; a repeated one takes the first. */
export function zonedToInstant(p: VisitParts, tz: string): Date {
  const wall = utcOfParts(p);
  const before = wall - tzOffsetMinutes(new Date(wall - DAY_MS), tz) * 60_000;
  const after = wall - tzOffsetMinutes(new Date(wall + DAY_MS), tz) * 60_000;
  const real = [before, after].filter((t) => utcOfParts(instantToZoned(new Date(t), tz)) === wall);
  // Neither matches: the time was skipped. The offset from before the change lands just after the gap.
  return new Date(real.length ? Math.min(...real) : before);
}

export const sameParts = (a: VisitParts, b: VisitParts): boolean => utcOfParts(a) === utcOfParts(b);
export const addDays = (p: VisitParts, days: number): VisitParts => ({ ...p, ...shiftDate(p, { days }) });
/** Calendar days from `a` to `b`, ignoring the time of day. */
export const dayDiff = (a: DateParts, b: DateParts): number => Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / DAY_MS);

export const nightsBetween = (arrive: Date, leave: Date, tz: string): number => dayDiff(instantToZoned(arrive, tz), instantToZoned(leave, tz));
/** "Day 3 of 10"; just "Day 3" when the end is unknown. Days are counted in the place's zone. */
export function stayDayLabel(now: Date, arrive: Date, leave: Date | null, tz: string): string {
  const day = Math.max(1, dayDiff(instantToZoned(arrive, tz), instantToZoned(now, tz)) + 1);
  if (!leave) return `Day ${day}`;
  const total = nightsBetween(arrive, leave, tz) + 1;
  return `Day ${Math.min(day, total)} of ${total}`;
}

export type TripPhase = 'far' | 'week' | 'today' | 'together' | 'ended';
/** Countdown days follow the viewer's calendar, like the Today card. */
export function tripPhase(now: Date, arrive: Date, leave: Date | null): TripPhase {
  if (leave && leave.getTime() <= now.getTime()) return 'ended';
  if (arrive.getTime() <= now.getTime()) return 'together';
  const days = dayDiff(datePartsOf(now), datePartsOf(arrive));
  return days <= 0 ? 'today' : days < 7 ? 'week' : 'far';
}

// ---- who travels and which zone

export type Traveler = 'me' | 'partner' | 'both';
export type Zones = { mine: string; theirs: string };

export const travelerOf = (travelerId: string | null, myId: string): Traveler => (travelerId === null ? 'both' : travelerId === myId ? 'me' : 'partner');

/** Who travels on the visit being counted down (the couple's date); null when no visit record is known for that date. */
export const countedTraveler = (v: { arrive_at: string; traveler_id: string | null } | null | undefined, countedAt: Date | null, myId: string): Traveler | null =>
  v && countedAt && new Date(v.arrive_at).getTime() === countedAt.getTime() ? travelerOf(v.traveler_id, myId) : null;

/** The landing day words. An unknown traveller names nobody. */
export const landingLine = (who: Traveler | null, partnerName: string | null | undefined, t: TFn): string =>
  who === 'partner' ? (partnerName ? t('visit.landsName', { name: partnerName }) : t('visit.landsThey'))
    : who === 'both' ? t('visit.landsBoth') : who === 'me' ? t('visit.landsMe') : t('visit.landsUnknown');

export type PlaneCities = { mine: string; theirs: string; destination?: string | null; myHome?: string };
/** The paper plane flies from the traveller's city to the other one. The saved cities belong to the couple, not to
 *  a person, so when the partner travels a city equal to their own is never used as the far end. */
export function planeEnds(who: Traveler | null, { mine, theirs, destination, myHome }: PlaneCities): { from: string; to: string } {
  if (who !== 'partner') return { from: mine, to: destination ?? theirs };
  const from = theirs || 'Your person';
  return { from, to: [destination, mine, myHome].find((city) => !!city && city !== from) || 'You' };
}

/** The place is where the person who stays lives; with both travelling, the chosen or saved zone. */
export const zoneFor = (who: Traveler, z: Zones, bothTz?: string | null): string =>
  who === 'partner' ? z.mine : who === 'me' ? z.theirs : bothTz || z.mine;

export type HomeTime = { who: 'me' | 'partner'; parts: VisitParts; otherDay: boolean };
/** The "other person" lines under a place time: the traveller's home time, or both homes; never a repeat. */
export function homeTimes(at: Date, placeTz: string, who: Traveler, z: Zones): HomeTime[] {
  const place = instantToZoned(at, placeTz);
  const out: HomeTime[] = [];
  for (const w of who === 'both' ? (['me', 'partner'] as const) : [who]) {
    const parts = instantToZoned(at, w === 'me' ? z.mine : z.theirs);
    if (sameParts(parts, place) || out.some((o) => sameParts(o.parts, parts))) continue;
    out.push({ who: w, parts, otherDay: dayDiff(place, parts) !== 0 });
  }
  return out;
}

// ---- the Set up draft

export type VisitFields = {
  arrive_at: string; leave_at: string | null; traveler_id: string | null; title: string | null;
  place_label: string | null; place_tz: string | null; travel_note: string | null; status: string;
  /** "Sets off" instants by user id. Missing from a server without migration 0058. */
  departs?: Record<string, string> | null;
};
export type SetOffWho = 'me' | 'partner';
/** Instants, not wall times: a clock change or a moved time zone can't shift an untouched one. */
export type SetOffs = { me: string | null; partner: string | null };
/** A set-off and the arrival it was chosen for (null: none was picked yet). Later arrivals move it from this pair, never from each other. */
export type SetOffPair = { at: string; arrive: VisitParts | null } | null;
export type VisitDraft = {
  /** null until picked: a new visit never starts with a made-up date. */
  arrive: VisitParts | null; leave: VisitParts | null; who: Traveler; tz: string;
  /** Zone used when both travel: the saved one, or the one picked in the sheet. */
  bothTz: string | null;
  place: string; note: string; title: string; status: 'thinking' | 'booked';
  /** Kept for both people; only travellers are shown and sent. */
  setOff: SetOffs;
  /** Memory for moveArrive only; isDirty ignores it. */
  setOffPair: { me: SetOffPair; partner: SetOffPair };
  /** Set while the saved place is left out because the visit moved to the other home. */
  placeCleared?: boolean;
};
/** What the draft was opened from, so an untouched time is saved back exactly as it was. */
export type DraftOrigin = {
  draft: VisitDraft; arriveIso: string | null; leaveIso: string | null; title: string | null;
  /** The server has sent `departs` for this visit, so it knows the field (migration 0058). */
  knowsDeparts: boolean;
};

export function newDraft(now: Date, z: Zones, seed?: { at?: Date | null; title?: string | null }): DraftOrigin {
  const tz = zoneFor('both', z);
  const seeded = seed?.at && seed.at.getTime() > now.getTime() ? seed.at : null;
  const arrive = seeded ? instantToZoned(seeded, tz) : null;
  const draft: VisitDraft = { arrive, leave: null, who: 'both', tz, bothTz: null, place: '', note: '', title: seeded ? seed?.title ?? '' : '', status: 'thinking', setOff: { me: null, partner: null }, setOffPair: { me: null, partner: null } };
  return { draft, arriveIso: seeded ? seeded.toISOString() : null, leaveIso: null, title: seeded ? seed?.title ?? null : null, knowsDeparts: false };
}

/** Where the Arrive sheet opens when nothing is picked yet: tomorrow at noon in the draft's zone. */
export const defaultArrive = (now: Date, tz: string): VisitParts => addDays({ ...instantToZoned(now, tz), hour: DEFAULT_HOUR, minute: 0 }, 1);
/** Where the Leave sheet opens: what is set, else a week after the arrival (or after the default one). */
export const defaultLeave = (d: VisitDraft, now: Date): VisitParts => d.leave ?? addDays(d.arrive ?? defaultArrive(now, d.tz), 7);

export function draftFromVisit(v: VisitFields, myId: string, z: Zones): DraftOrigin {
  const who = travelerOf(v.traveler_id, myId);
  const tz = v.place_tz || zoneFor(who, z);
  const departs = v.departs ?? {};
  const theirId = Object.keys(departs).find((id) => id !== myId);
  const arrive = instantToZoned(new Date(v.arrive_at), tz);
  const setOff: SetOffs = { me: departs[myId] ?? null, partner: theirId ? departs[theirId] : null };
  const pair = (at: string | null): SetOffPair => (at ? { at, arrive } : null);
  const draft: VisitDraft = {
    arrive, leave: v.leave_at ? instantToZoned(new Date(v.leave_at), tz) : null,
    who, tz, bothTz: v.place_tz, place: v.place_label ?? '', note: v.travel_note ?? '', title: v.title ?? '',
    status: v.status === 'booked' ? 'booked' : 'thinking',
    setOff, setOffPair: { me: pair(setOff.me), partner: pair(setOff.partner) },
  };
  return { draft, arriveIso: v.arrive_at, leaveIso: v.leave_at, title: v.title, knowsDeparts: !!v.departs };
}

/** Changing who travels keeps the typed wall time and moves the zone. */
export function withTraveler(d: VisitDraft, who: Traveler, z: Zones, origin: DraftOrigin): VisitDraft {
  const next: VisitDraft = { ...d, who, tz: who === origin.draft.who ? (who === 'both' ? d.bothTz || origin.draft.tz : origin.draft.tz) : zoneFor(who, z, d.bothTz) };
  // A saved place belongs to the home it was saved for: it goes when the visit moves to the other one, and comes back.
  const from = origin.draft.who;
  const saved = origin.draft.place;
  if (from === 'both' || !saved || who === 'both') return next;
  if (who !== from && d.place === saved) return { ...next, place: '', placeCleared: true };
  if (who === from && d.placeCleared && !d.place) return { ...next, place: saved, placeCleared: undefined };
  return next;
}

/** The saved instant while the draft still shows that moment, in whatever zone. */
function instantOf(p: VisitParts, tz: string, iso: string | null): string {
  return iso && sameParts(p, instantToZoned(new Date(iso), tz)) ? iso : zonedToInstant(p, tz).toISOString();
}

/** After a change of zone (a city, the zone itself, who travels). What is still to come keeps its wall time; a saved
 *  arrival or goodbye that has already happened stays the same moment, or the visit could not be saved any more (QA-P2-288). */
export function keepPast(prev: VisitDraft, next: VisitDraft, o: DraftOrigin, now: Date): VisitDraft {
  if (next.tz === prev.tz) return next;
  const was = draftInstants(prev, o);
  const held = (iso: string | null, saved: string | null) => !!iso && iso === saved && Date.parse(iso) <= now.getTime();
  return {
    ...next,
    arrive: held(was.arrive, o.arriveIso) ? instantToZoned(new Date(was.arrive!), next.tz) : next.arrive,
    leave: held(was.leave, o.leaveIso) ? instantToZoned(new Date(was.leave!), next.tz) : next.leave,
  };
}

export function draftInstants(d: VisitDraft, o: DraftOrigin): { arrive: string | null; leave: string | null } {
  return {
    arrive: d.arrive ? instantOf(d.arrive, d.tz, o.arriveIso) : null,
    leave: d.leave ? instantOf(d.leave, d.tz, o.leaveIso) : null,
  };
}

/** null when fine, otherwise a warm message. The date limits only apply to an arrival that was changed (as on the server). */
export function validateDraft(d: VisitDraft, o: DraftOrigin, now: Date): string | null {
  const t = draftInstants(d, o);
  if (!d.arrive || !t.arrive) return 'Pick the day you’ll be together.';
  const arrive = new Date(t.arrive);
  if (t.arrive !== o.arriveIso) {
    if (dayDiff(instantToZoned(now, d.tz), d.arrive) < 0) return 'Pick today or a day still to come.';
    const limit = new Date(now); limit.setFullYear(limit.getFullYear() + MAX_YEARS_AHEAD);
    if (arrive.getTime() > limit.getTime()) return 'That’s more than ten years away. Pick a closer day.';
  }
  if (t.leave) {
    const stay = new Date(t.leave).getTime() - arrive.getTime();
    if (stay <= 0) return 'The goodbye needs to come after the hello. Check the leave time.';
    if (stay > MAX_STAY_DAYS * DAY_MS) return 'That’s longer than a year together. Pick an earlier leave date.';
  }
  return null;
}

const compared = ({ setOffPair: _memory, ...rest }: VisitDraft) => JSON.stringify(rest);
export const isDirty = (d: VisitDraft, o: DraftOrigin): boolean => compared(d) !== compared(o.draft);

// ---- setting off (each time is picked in that person's home zone)

const HOUR_MS = 3_600_000;
export const SET_OFF_MAX_HOURS = 72;
export const SET_OFF_START_HOURS = 12;

/** The people who travel, partner first. */
export const travellers = (who: Traveler): SetOffWho[] => (who === 'both' ? ['partner', 'me'] : [who]);

/** Picking a new arrival: a set-off still ahead moves by as much as the arrival differs from the one in its pair,
 *  a past one stays. Both arrivals are read in today's place zone, so a changed zone moves nothing. */
export function moveArrive(d: VisitDraft, o: DraftOrigin, arrive: VisitParts, now: Date): VisitDraft {
  const next: VisitDraft = { ...d, arrive, setOff: { ...d.setOff }, setOffPair: { ...d.setOffPair } };
  const instant = (p: VisitParts) => Date.parse(draftInstants({ ...d, arrive: p }, o).arrive!);
  for (const who of ['me', 'partner'] as const) {
    const pair = d.setOffPair[who];
    if (!pair) continue;
    // Chosen before any arrival: this one becomes its partner and nothing moves.
    if (!pair.arrive) { next.setOffPair[who] = { at: pair.at, arrive }; continue; }
    const by = instant(arrive) - instant(pair.arrive);
    next.setOff[who] = by && Date.parse(pair.at) > now.getTime() ? new Date(Date.parse(pair.at) + by).toISOString() : pair.at;
  }
  return next;
}

/** Where the picker opens: the saved time, else 12 hours before the arrival (or before the default one). */
export function setOffStart(d: VisitDraft, o: DraftOrigin, who: SetOffWho, homeTz: string, now: Date): VisitParts {
  const saved = d.setOff[who];
  if (saved) return instantToZoned(new Date(saved), homeTz);
  const arrive = draftInstants(d, o).arrive;
  const landing = arrive ? new Date(arrive) : zonedToInstant(defaultArrive(now, d.tz), d.tz);
  return instantToZoned(new Date(landing.getTime() - SET_OFF_START_HOURS * HOUR_MS), homeTz);
}

/** The picker's answer (null = Clear). The same wall time keeps the instant it had. */
export function pickSetOff(d: VisitDraft, who: SetOffWho, parts: VisitParts | null, homeTz: string): VisitDraft {
  const was = d.setOff[who];
  const at = parts ? instantOf(parts, homeTz, was) : null;
  return { ...d, setOff: { ...d.setOff, [who]: at }, setOffPair: { ...d.setOffPair, [who]: at ? { at, arrive: d.arrive } : null } };
}

/** What is sent: null for someone who doesn't travel and for an empty time. Nothing at all (undefined) when there
 *  is no time and the server hasn't shown it knows the field, so saving still works before migration 0058. */
export function departsToSend(d: VisitDraft, o: DraftOrigin): SetOffs | undefined {
  const out = { me: d.who === 'partner' ? null : d.setOff.me, partner: d.who === 'me' ? null : d.setOff.partner };
  return !o.knowsDeparts && !out.me && !out.partner ? undefined : out;
}

/** The two checks on Save, run after validateDraft. Returns the key of the message, or null. */
export function setOffError(d: VisitDraft, o: DraftOrigin): 'distance.setOffAfterLanding' | 'distance.setOffTooEarly' | null {
  const arrive = draftInstants(d, o).arrive;
  if (!arrive) return null;
  for (const who of travellers(d.who)) {
    const at = d.setOff[who];
    if (!at) continue;
    const before = Date.parse(arrive) - Date.parse(at);
    if (before <= 0) return 'distance.setOffAfterLanding';
    if (before > SET_OFF_MAX_HOURS * HOUR_MS) return 'distance.setOffTooEarly';
  }
  return null;
}

// ---- the profile the zones come from

/** 'ready' needs the profile itself (a cached one counts even if a refetch failed); otherwise a failure must be shown. */
export function profileState(data: unknown, isError: boolean, fetchStatus: string): 'ready' | 'failed' | 'loading' {
  if (data) return 'ready';
  return isError || data === null || fetchStatus === 'paused' ? 'failed' : 'loading';
}

// ---- ideas

/** Open first, then done; each by position, then by when it was added. */
export function sortIdeas<T extends { kind: string; done: boolean; position: number; created_at: string }>(items: T[]): T[] {
  return items.filter((i) => i.kind === 'idea')
    .sort((a, b) => Number(a.done) - Number(b.done) || a.position - b.position || Date.parse(a.created_at) - Date.parse(b.created_at));
}

export function ideasCount(items: { kind: string; done: boolean }[]): string | null {
  const ideas = items.filter((i) => i.kind === 'idea');
  if (!ideas.length) return null;
  return `${ideas.length} ${ideas.length === 1 ? 'idea' : 'ideas'}, ${ideas.filter((i) => i.done).length} done`;
}
