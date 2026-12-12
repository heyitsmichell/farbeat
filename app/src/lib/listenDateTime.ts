import { toHHMM } from './timePicker';

export type ListenScheduleParts = { weekday: number; minutes: number };

function zonedParts(date: Date, tz: string): { year: number; month: number; day: number; hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value);
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour'), minute: get('minute') };
}

export function schedulePartsInZone(date: Date, tz: string): ListenScheduleParts {
  const local = zonedParts(date, tz);
  return {
    weekday: new Date(Date.UTC(local.year, local.month - 1, local.day)).getUTCDay(),
    minutes: local.hour * 60 + local.minute,
  };
}

function dateAtLocalTime(year: number, month: number, day: number, hour: number, minute: number, tz: string): Date {
  const target = Date.UTC(year, month - 1, day, hour, minute);
  let guess = target;
  const seen = new Set<number>();
  for (let i = 0; i < 8; i += 1) {
    const actual = zonedParts(new Date(guess), tz);
    const represented = Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute);
    const adjustment = target - represented;
    if (adjustment === 0) return new Date(guess);
    const next = guess + adjustment;
    if (seen.has(next)) {
      const forward = [guess, next]
        .map((instant) => {
          const local = zonedParts(new Date(instant), tz);
          return {
            instant,
            represented: Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute),
          };
        })
        .filter((candidate) => candidate.represented > target)
        .sort((a, b) => a.represented - b.represented)[0];
      return new Date(forward?.instant ?? guess);
    }
    seen.add(guess);
    guess = next;
  }
  return new Date(guess);
}

export function nextWeeklyOccurrence(weekday: number, minutes: number, tz: string, now: Date = new Date()): Date {
  const local = zonedParts(now, tz);
  const today = Date.UTC(local.year, local.month - 1, local.day);
  const currentWeekday = new Date(today).getUTCDay();
  let dayOffset = (weekday - currentWeekday + 7) % 7;
  let day = new Date(today + dayOffset * 86_400_000);
  let occurrence = dateAtLocalTime(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), Math.floor(minutes / 60), minutes % 60, tz);
  if (occurrence <= now) {
    dayOffset += 7;
    day = new Date(today + dayOffset * 86_400_000);
    occurrence = dateAtLocalTime(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), Math.floor(minutes / 60), minutes % 60, tz);
  }
  return occurrence;
}

export function listenDateInputForPreview(preview: ListenScheduleParts): { weekday: number; localTime: string } {
  return { weekday: preview.weekday, localTime: toHHMM(preview.minutes) };
}
