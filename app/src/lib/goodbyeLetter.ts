// Pure rules for the letter that opens after goodbye: what the page shows, its date line, and a safe retry.
import { dayText, timeText } from '../components/visit/format';
import { placeFromTz } from './place';
import { instantToZoned, sameParts } from './visitLogic';

export const LETTER_TITLE = 'For after goodbye';
/** The limit of letter_bodies.body. */
export const BODY_MAX = 10_000;
export const COUNTER_FROM = BODY_MAX - 500;

export type LetterPage = 'no_visit' | 'no_leave' | 'ended' | 'write';

export function letterPage(visit: { leave_at: string | null } | null, now: Date): LetterPage {
  if (!visit) return 'no_visit';
  if (!visit.leave_at) return 'no_leave';
  return Date.parse(visit.leave_at) <= now.getTime() ? 'ended' : 'write';
}

/** Goodbye tile's letter row: once goodbye has passed only a sealed letter is still worth showing. */
export const showLetterRow = (visit: { leave_at: string | null } | null, sealed: boolean, now: Date): boolean =>
  sealed || letterPage(visit, now) !== 'ended';

/** "Opens after Sat, Jan 2 · 11:15 am" in the place's time, naming the city when my own clock reads differently. */
export function opensLine(leaveAt: string, placeTz: string, myTz: string, use24: boolean, now: Date): string {
  const at = new Date(leaveAt);
  const there = instantToZoned(at, placeTz);
  const line = `Opens after ${dayText(there, now)} · ${timeText(there, use24)}`;
  if (sameParts(there, instantToZoned(at, myTz))) return line;
  const city = placeFromTz(placeTz);
  return city ? `${line} in ${city}` : `${line} there`;
}

export type SealIo = {
  /** The letter with this id, if the server has it. `body: null` is an envelope without its words. */
  find: () => Promise<{ body: string | null } | null>;
  create: () => Promise<unknown>;
  addBody: () => Promise<unknown>;
};
/** 'sealed_earlier': an earlier try got through, with other words than the ones on screen now. */
export type SealResult = 'sealed' | 'sealed_earlier';

/**
 * Seal under one id, however often it takes. After a try that may have reached the server (`tried`), look first:
 * the letter may be there, or only its envelope. After a failure, look again: only the reply may have been lost.
 */
export async function sealOnce(tried: boolean, words: string, io: SealIo): Promise<SealResult> {
  const before = tried ? await io.find() : null;
  if (before && before.body !== null) return before.body === words ? 'sealed' : 'sealed_earlier';
  try {
    await (before ? io.addBody() : io.create());
    return 'sealed';
  } catch (error) {
    const after = await io.find().catch(() => null);
    if (after?.body === words) return 'sealed';
    throw error;
  }
}
