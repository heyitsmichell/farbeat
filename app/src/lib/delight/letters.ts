// Open-when letters (F6, ADR-019). Pure helpers; the server (open_letter) is the real gate.

export type LetterMeta = {
  author_id: string; recipient_id: string; unlock_type: 'date' | 'feeling' | 'reunion';
  unlock_at: string | null; opened_at: string | null;
};
export type LetterState = 'mine' | 'opened' | 'ready' | 'sealed';

export const UNLOCK_LABELS: Record<LetterMeta['unlock_type'], string> = {
  date: 'On a special date', feeling: 'When you feel it', reunion: 'When you are together',
};

/** 'mine' = I wrote it (always readable). For received letters: opened, ready to open, or sealed. */
export function letterState(l: LetterMeta, me: string, now: Date = new Date()): LetterState {
  if (l.author_id === me) return 'mine';
  if (l.opened_at) return 'opened';
  if (l.unlock_type === 'feeling') return 'ready';
  if (l.unlock_type === 'date') return l.unlock_at && new Date(l.unlock_at).getTime() <= now.getTime() ? 'ready' : 'sealed';
  return 'sealed'; // reunion: the server decides (next_visit_at passed, or both tapped "we're together")
}

export function unlockHint(l: LetterMeta, now: Date = new Date()): string {
  if (l.unlock_type === 'feeling') return 'Open whenever you need it';
  if (l.unlock_type === 'reunion') return 'Opens when you are together';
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
