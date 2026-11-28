// Offline banner copy for Today (QA-D13).
import { agoLabel } from './time';

/** Relative time, so it can't be mistaken for the partner's clock (QA-O31). */
export function offlineBody(partner: string, skyAt: Date | null, now: Date = new Date()): string {
  const sky = skyAt && skyAt.getTime() > 0
    ? `${partner}'s sky was updated ${agoLabel(skyAt.toISOString(), now)}.`
    : `${partner}'s sky may be out of date.`;
  return `${sky} Hearts you send wait here and go as soon as you're back.`;
}
export const waitingLine = (n: number) => `${n} ${n === 1 ? 'heart' : 'hearts'} waiting to send`;
