// Pure rules for the live date: which view to show, the server clock and timer, who goes first, the save draft.
import type { DateSession, DateStep } from './datesApi';

/** Part 3 creates /vault/bucket. Until then a bucket step has no button. */
export const BUCKET_ROUTE_READY: boolean = true;
export const POLL_MS = 20_000;
export const MOVED_MS = 4_000;
export const LIVE_WINDOW_MS = 2 * 60 * 60_000;
export const SAVE_WINDOW_MS = 24 * 60 * 60_000;

/** A session plus how far the server clock is ahead of this phone, measured when it arrived. */
export type LiveSession = DateSession & { offset_ms: number };

export function isSession(v: unknown): v is DateSession {
  const s = v as Partial<DateSession> | null | undefined;
  return !!s && typeof s === 'object' && typeof s.id === 'string' && typeof s.step === 'number' && Array.isArray(s.steps);
}

/** server_now is taken to be the middle of the round trip. */
export function stampSession(s: DateSession, sentAt: number, receivedAt: number): LiveSession {
  const server = Date.parse(s.server_now);
  return { ...s, offset_ms: Number.isFinite(server) ? server - (sentAt + receivedAt) / 2 : 0 };
}

/** Answers can arrive out of order: one the server made earlier never replaces what we have. */
export function newerSession<T extends { server_now: string }>(cached: T | null | undefined, answer: T): T {
  return cached && Date.parse(cached.server_now) > Date.parse(answer.server_now) ? cached : answer;
}

export const serverTime = (s: LiveSession, phoneNow: number) => phoneNow + s.offset_ms;
const ms = (iso: string | null | undefined) => (iso ? Date.parse(iso) : NaN);

/** When the live window closes. NaN if the date never started. */
export function endsAt(s: DateSession): number {
  const ends = ms(s.ends_at);
  return Number.isFinite(ends) ? ends : ms(s.started_at) + LIVE_WINDOW_MS;
}

/** Finished by a person, or by the two hour window. */
export function finishedAt(s: LiveSession, phoneNow: number): number | null {
  const done = ms(s.finished_at);
  if (Number.isFinite(done)) return done;
  const ends = endsAt(s);
  return serverTime(s, phoneNow) >= ends ? ends : null;
}

export type LiveView = 'ready' | 'step' | 'save';
export function sessionView(s: LiveSession, phoneNow: number): LiveView {
  if (finishedAt(s, phoneNow) != null) return 'save';
  return s.step < 1 ? 'ready' : 'step';
}

export function saveTooLate(s: LiveSession, phoneNow: number): boolean {
  const done = finishedAt(s, phoneNow);
  return !s.saved && done != null && serverTime(s, phoneNow) - done > SAVE_WINDOW_MS;
}

// ---- timer
export type TimerState = 'idle' | 'running' | 'paused' | 'done';
export function timerView(s: LiveSession, phoneNow: number): { state: TimerState; left: number } {
  const total = s.steps[s.step - 1]?.seconds ?? 0;
  const ends = ms(s.timer_ends_at);
  if (Number.isFinite(ends)) {
    const left = Math.max(0, Math.ceil((ends - serverTime(s, phoneNow)) / 1000));
    return { state: left > 0 ? 'running' : 'done', left };
  }
  if (s.timer_left_s != null) return { state: s.timer_left_s > 0 ? 'paused' : 'done', left: Math.max(0, s.timer_left_s) };
  return { state: 'idle', left: total };
}

export const formatTimer = (secs: number) => `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;

// ---- optimistic changes (the server's answer always replaces them)
export function withStep(s: LiveSession, to: number, myId: string, phoneNow: number): LiveSession {
  const at = new Date(serverTime(s, phoneNow)).toISOString();
  if (to > s.step_count) return { ...s, finished_at: at, timer_ends_at: null, timer_left_s: null };
  return { ...s, step: Math.max(1, to), step_by: myId, step_at: at, timer_ends_at: null, timer_left_s: null };
}

/** The step to announce when the partner moved it, else null. */
export function movedByPartner(prevStep: number | null, s: Pick<DateSession, 'step' | 'step_by'>, myId: string): number | null {
  if (prevStep == null || prevStep < 1 || s.step === prevStep || s.step < 1 || !s.step_by || s.step_by === myId) return null;
  return s.step;
}

/** "one" is the member whose user id sorts first, "other" the second, so both phones name the same person. */
export function whoGoesFirst(first: DateStep['first'], myId: string, partnerId: string | null | undefined): 'me' | 'partner' | null {
  if (!first || !myId || !partnerId) return null;
  const meIsOne = myId < partnerId;
  return (first === 'one') === meIsOne ? 'me' : 'partner';
}

// ---- presence
export type Presence = 'unknown' | 'here' | 'away' | 'notYet' | 'offline';
export function presenceOf(here: boolean | null, seen: boolean, offline = false): Presence {
  // Without a connection the last thing we heard about them may be out of date.
  if (offline) return 'offline';
  if (here == null) return 'unknown';
  if (here) return 'here';
  return seen ? 'away' : 'notYet';
}

// ---- feature steps
const FEATURE_ROUTES = { draw: '/draw-together', listen: '/listen', letter: '/letters/compose', bucket: '/vault/bucket', ideas: '/visit/ideas' } as const;
export function featureRoute(feature: DateStep['feature'], bucketReady: boolean = BUCKET_ROUTE_READY): string | null {
  if (!feature || (feature === 'bucket' && !bucketReady)) return null;
  return FEATURE_ROUTES[feature] ?? null;
}

// ---- save draft: ids are made once, so a retry sends the same ones
export type DraftPhoto = { id: string; uri: string; mime: string | null };
export type SaveDraft = { memoryId: string; caption: string; photo: DraftPhoto | null; tried: boolean };
export const draftKey = (sessionId: string) => `dateSave.${sessionId}`;
/** Set (true) by "Not now": the library stops offering "Keep this one" for this session on this phone. */
export const saveAsideKey = (sessionId: string) => `dateSaveAside.${sessionId}`;

export const PHOTO_MAX_BYTES = 10 * 1024 * 1024;
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
export type PhotoCheck = 'jpg' | 'png' | 'unreadable' | 'tooBig' | 'unsupported';
/** Judged on the bytes actually read: a picker's size and type can be missing or wrong. */
export function checkPhoto(bytes: Uint8Array): PhotoCheck {
  if (!bytes.length) return 'unreadable';
  if (bytes.length > PHOTO_MAX_BYTES) return 'tooBig';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  return PNG.every((b, i) => bytes[i] === b) ? 'png' : 'unsupported';
}
export function readDraft(raw: string | null | undefined, newId: () => string): SaveDraft {
  try {
    const d = raw ? (JSON.parse(raw) as Partial<SaveDraft>) : null;
    if (d && typeof d.memoryId === 'string') {
      const p = d.photo;
      return {
        memoryId: d.memoryId, caption: typeof d.caption === 'string' ? d.caption : '', tried: d.tried === true,
        photo: p && typeof p.id === 'string' && typeof p.uri === 'string' ? { id: p.id, uri: p.uri, mime: p.mime ?? null } : null,
      };
    }
  } catch { /* a broken draft starts again */ }
  return { memoryId: newId(), caption: '', photo: null, tried: false };
}

/** date_save returns the first save. True when the answer names a memory that is not mine. */
export function savedByOther(result: unknown, memoryId: string): boolean {
  const id = (result as { memory_id?: unknown } | null | undefined)?.memory_id;
  return typeof id === 'string' && id !== memoryId;
}

export type SavedNote = 'already' | 'partner' | null;
/** `wasOpen`: it was not saved when I got here. `tried`: I have pressed Save, so it may well be mine. */
export function savedNote(saved: boolean, wasOpen: boolean, tried: boolean): SavedNote {
  if (!saved) return null;
  return wasOpen && !tried ? 'partner' : 'already';
}
