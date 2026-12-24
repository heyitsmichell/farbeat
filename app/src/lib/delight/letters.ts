// Open-when letters (F6, ADR-019). Pure helpers; the server (open_letter) is the real gate.
import { datePartsOf, shiftDate, type DateParts } from '../visitLogic';

export type LetterMeta = {
  author_id: string; recipient_id: string; unlock_type: 'date' | 'feeling' | 'reunion' | 'after_visit';
  unlock_at: string | null; opened_at: string | null;
};
export type LetterState = 'mine' | 'opened' | 'ready' | 'sealed';

/** The choices in Write a letter. A goodbye letter is written from the visit, so it is not one of them. */
export const UNLOCK_LABELS: Record<Exclude<LetterMeta['unlock_type'], 'after_visit'>, string> = {
  date: 'On a special date', feeling: 'When you feel it', reunion: "When you're together",
};

export const unlockLabel = (t: LetterMeta['unlock_type']): string => (t === 'after_visit' ? 'After goodbye' : UNLOCK_LABELS[t]);

/** 'mine' = I wrote it (always readable). For received letters: opened, ready to open, or sealed. */
export function letterState(l: LetterMeta, me: string, now: Date = new Date()): LetterState {
  if (l.author_id === me) return 'mine';
  if (l.opened_at) return 'opened';
  if (l.unlock_type === 'feeling') return 'ready';
  if (l.unlock_type === 'date') return l.unlock_at && new Date(l.unlock_at).getTime() <= now.getTime() ? 'ready' : 'sealed';
  return 'sealed'; // reunion and after_visit: only the server knows
}

export function unlockHint(l: LetterMeta, now: Date = new Date()): string {
  if (l.unlock_type === 'feeling') return 'Open whenever you need it';
  if (l.unlock_type === 'reunion') return 'Opens when you are together';
  if (l.unlock_type === 'after_visit') return 'Opens after goodbye';
  if (!l.unlock_at) return 'Opens on a special date';
  const days = Math.ceil((new Date(l.unlock_at).getTime() - now.getTime()) / 86_400_000);
  return days <= 0 ? 'Ready to open' : `Opens in ${days} day${days === 1 ? '' : 's'}`;
}

/** "YYYY-MM-DD" -> noon local time that day (so timezone shifts can't move the date). null if invalid or in the past. */
export function parseUnlockDate(input: string, now: Date = new Date()): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input.trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
  if (d.getFullYear() !== Number(m[1]) || d.getMonth() !== Number(m[2]) - 1 || d.getDate() !== Number(m[3])) return null;
  return d.getTime() > now.getTime() ? d : null;
}

export const LETTER_MAX_YEARS = 5;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const formatDay = (d: Date): string => `${d.getDate()} ${MONTHS[d.getMonth()]}`;
export const formatDayLong = (d: Date): string => `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;

/** Compose default: 7 days from today. */
export const defaultUnlockParts = (now: Date = new Date()): DateParts => shiftDate(datePartsOf(now), { days: 7 });

/** Stepper date -> error text or null. Tomorrow at the earliest, 5 years out at the latest. */
export function validateUnlockParts(p: DateParts, now: Date = new Date()): string | null {
  const day = new Date(p.y, p.m - 1, p.d, 12);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
  if (day.getTime() <= today.getTime()) return 'Pick a day after today.';
  const max = shiftDate(datePartsOf(now), { months: LETTER_MAX_YEARS * 12 });
  if (day.getTime() > new Date(max.y, max.m - 1, max.d, 12).getTime()) return `Pick a day within ${LETTER_MAX_YEARS} years.`;
  return null;
}

/** Stored unlock_at rule (unchanged): noon local time on the chosen day. */
export const unlockFromParts = (p: DateParts, now: Date = new Date()): Date | null =>
  validateUnlockParts(p, now) ? null : new Date(p.y, p.m - 1, p.d, 12, 0, 0);

export const sendLabel = (t: LetterMeta['unlock_type']): string => (t === 'feeling' ? 'Send' : 'Seal and send');

export type RowInfo = { sealed: boolean; canOpen: boolean; line: string; sheet: string | null };
/** List row for a received letter. `sheet` is the "Not yet." body when tapping a sealed one. */
export function recipientRow(l: LetterMeta, me: string, name: string, now: Date = new Date()): RowInfo {
  const st = letterState(l, me, now);
  if (st === 'opened') return { sealed: false, canOpen: true, line: `From ${name}`, sheet: null };
  if (st === 'ready') return { sealed: false, canOpen: true, line: `From ${name} · ready to open`, sheet: null };
  // No sheet and no date: the letter follows the visit, so its page asks the server.
  if (l.unlock_type === 'after_visit') return { sealed: true, canOpen: true, line: `From ${name} · opens after goodbye`, sheet: null };
  if (l.unlock_type === 'reunion') return { sealed: true, canOpen: false, line: `From ${name} · opens together`, sheet: "This one opens when you're together." };
  const at = l.unlock_at ? new Date(l.unlock_at) : null;
  const days = at ? Math.ceil((at.getTime() - now.getTime()) / 86_400_000) : 0;
  return { sealed: true, canOpen: false, line: `From ${name} · opens in ${days} day${days === 1 ? '' : 's'}`,
    sheet: `This one opens on ${at ? formatDayLong(at) : 'a special day'}. ${name} sealed it just for that day.` };
}

export type DetailView = 'letter' | 'reveal' | 'sealed';
/** What the detail screen shows first. Reunion and after_visit are server-decided: they get the reveal and map LETTER_LOCKED to "Not yet". */
export function detailView(l: LetterMeta, me: string, now: Date = new Date()): DetailView {
  const st = letterState(l, me, now);
  if (st === 'mine' || st === 'opened') return 'letter';
  if (st === 'ready' || l.unlock_type === 'reunion' || l.unlock_type === 'after_visit') return 'reveal';
  return 'sealed';
}
