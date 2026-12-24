import type { VisitData, VisitItem } from '../src/lib/visitApi';
import {
  chipParts, cleanNote, createDayWriter, createSerial, dayA11yLabel, dayKeyOf, dayValue, initialDay, markedDays, dayScrollOffset,
  nearestDay, noteConflict, noUnpinnedText, pinnedByDay, shortDay, unpinnedIdeas, visitDays, withDayValue, type DayValue,
} from '../src/lib/visitDays';

const item = (id: string, over: Partial<VisitItem> = {}): VisitItem => ({
  id, visit_id: 'v', couple_id: 'c', kind: 'idea', owner_id: null, created_by: 'me', body: id,
  day: null, done: false, position: 1, created_at: '2026-12-01T00:00:00Z', ...over,
});

describe('day keys and ranges', () => {
  it('counts days on the calendar of the visit’s zone, both ends included', () => {
    // 20:00 UTC on the 23rd is already the 24th in Auckland.
    expect(dayKeyOf(new Date('2026-12-23T20:00:00Z'), 'Pacific/Auckland')).toBe('2026-12-24');
    expect(dayKeyOf(new Date('2026-12-23T20:00:00Z'), 'Pacific/Honolulu')).toBe('2026-12-23');
    expect(visitDays('2026-12-23T20:00:00Z', '2026-12-26T01:00:00Z', 'Pacific/Auckland')).toEqual(['2026-12-24', '2026-12-25', '2026-12-26']);
  });

  it('neither skips nor repeats a day over a clock change', () => {
    expect(visitDays('2027-03-27T22:30:00Z', '2027-03-29T22:30:00Z', 'Europe/London')).toEqual(['2027-03-27', '2027-03-28', '2027-03-29']);
    expect(visitDays('2026-10-31T04:30:00Z', '2026-11-03T04:30:00Z', 'America/New_York')).toEqual(['2026-10-31', '2026-11-01', '2026-11-02']);
  });

  it('shows two weeks when the end is unknown, and any later day with something on it', () => {
    const days = visitDays('2026-12-24T10:00:00Z', null, 'UTC', ['2026-12-25', '2027-02-01', '2027-01-20']);
    expect(days).toHaveLength(16);
    expect(days[13]).toBe('2027-01-06');
    expect(days.slice(14)).toEqual(['2027-01-20', '2027-02-01']);
  });

  it('marks days with pins, tags or notes only', () => {
    const rows = [
      { visit_id: 'v', day: '2027-01-03', kind: 'special', note: null },
      { visit_id: 'v', day: '2027-01-04', kind: null, note: null },
    ];
    expect(markedDays([item('a', { day: '2027-01-02' }), item('b')], rows)).toEqual(['2027-01-02', '2027-01-03']);
  });

  it('starts on today inside the visit, else arrival, and falls back to the nearest day', () => {
    const days = ['2026-12-24', '2026-12-25', '2026-12-26'];
    expect(initialDay(days, '2026-12-25')).toBe('2026-12-25');
    expect(initialDay(days, '2026-12-01')).toBe('2026-12-24');
    expect(nearestDay(days, '2026-12-30')).toBe('2026-12-26');
    expect(nearestDay(days, '2026-12-01')).toBe('2026-12-24');
    expect(nearestDay(['2026-12-24', '2026-12-26'], '2026-12-25')).toBe('2026-12-24');
  });
});

describe('grouping, merging and labels', () => {
  it('groups pinned ideas by day and keeps done ones out of the unpinned list', () => {
    const items = [item('done', { day: '2026-12-25', done: true, position: 0 }), item('open', { day: '2026-12-25' }), item('free'), item('old', { done: true }), item('sock', { kind: 'pack' })];
    expect(pinnedByDay(items).get('2026-12-25')?.map((i) => i.id)).toEqual(['open', 'done']);
    expect(unpinnedIdeas(items).map((i) => i.id)).toEqual(['free']);
  });

  it('tells no ideas apart from none left to pin', () => {
    expect(noUnpinnedText([])).toBe('No ideas yet. Add one first.');
    expect(noUnpinnedText([item('sock', { kind: 'pack' })])).toBe('No ideas yet. Add one first.');
    expect(noUnpinnedText([item('a', { day: '2026-12-25' })])).toBe('Every idea has a day already.');
    expect(noUnpinnedText([item('b', { done: true })])).toBe('Every idea has a day already.');
  });

  it('changes a tag without wiping the note, and drops an empty day', () => {
    const data = { visit: { id: 'v' }, items: [], days: [{ visit_id: 'v', day: 'd', kind: null, note: 'Slow' }] } as unknown as VisitData;
    const tagged = withDayValue(data, 'v', 'd', { kind: 'special' });
    expect(dayValue(tagged.days, 'd')).toEqual({ kind: 'special', note: 'Slow' });
    expect(withDayValue(tagged, 'v', 'd', { kind: null, note: null }).days).toEqual([]);
    expect(withDayValue(data, 'other', 'd', { kind: 'special' })).toBe(data);
  });

  it('asks only when their change would be replaced', () => {
    expect(noteConflict('a', 'a', 'mine')).toBe(false);
    expect(noteConflict('a', 'theirs', 'mine')).toBe(true);
    expect(noteConflict('a', 'same', 'same')).toBe(false);
    expect(noteConflict(null, 'theirs', null)).toBe(true);
    expect(cleanNote('   ')).toBeNull();
  });

  it('writes dates and labels', () => {
    expect(shortDay('2026-12-25')).toBe('Fri 25 Dec');
    expect(chipParts('2027-01-02')).toEqual({ weekday: 'Sat', date: '2' });
    expect(dayA11yLabel('2027-01-02', { goodbye: true, ideas: 1 })).toBe('Saturday 2 January, goodbye day, 1 idea');
    expect(dayA11yLabel('2026-12-25', { goodbye: false, ideas: 0 })).toBe('Friday 25 December, 0 ideas');
  });
});

function fakeDay(start: DayValue) {
  let value = start;
  const sent: DayValue[] = [];
  const fail: boolean[] = [];
  const settled = jest.fn();
  const writer = createDayWriter({
    cancel: async () => {},
    read: () => value,
    write: (_, patch) => { value = { ...value, ...patch }; },
    send: async (_, v) => {
      sent.push(v);
      if (fail.shift()) throw new Error('no');
    },
    settled,
  });
  return { writer, sent, fail, settled, now: () => value };
}

describe('saving', () => {
  it('runs one after the other, past a failure', async () => {
    const serial = createSerial();
    const order: number[] = [];
    const first = serial(async () => { await new Promise((r) => setTimeout(r, 5)); order.push(1); throw new Error('x'); });
    const second = serial(async () => { order.push(2); });
    await expect(first).rejects.toThrow('x');
    await second;
    expect(order).toEqual([1, 2]);
  });

  it('ends on the last tag tapped and always sends the note with it', async () => {
    const d = fakeDay({ kind: null, note: 'Slow' });
    await Promise.all([d.writer.setKind('d', 'ordinary'), d.writer.setKind('d', 'special')]);
    expect(d.sent).toEqual([{ kind: 'ordinary', note: 'Slow' }, { kind: 'special', note: 'Slow' }]);
    expect(d.now()).toEqual({ kind: 'special', note: 'Slow' });
    expect(d.settled).toHaveBeenCalledTimes(1);
  });

  it('rolls back to what the server last took', async () => {
    const d = fakeDay({ kind: null, note: null });
    d.fail.push(false, true);
    const first = d.writer.setKind('d', 'ordinary');
    const second = d.writer.setKind('d', 'special');
    await first;
    await expect(second).rejects.toThrow('no');
    expect(d.now().kind).toBe('ordinary');
  });

  it('keeps the tag when saving a note, and shows the note only once saved', async () => {
    const d = fakeDay({ kind: 'special', note: 'Old' });
    d.fail.push(true);
    await expect(d.writer.setNote('d', 'New')).rejects.toThrow('no');
    expect(d.now().note).toBe('Old');
    await d.writer.setNote('d', 'New');
    expect(d.sent[1]).toEqual({ kind: 'special', note: 'New' });
    expect(d.now().note).toBe('New');
  });
});

describe('keeping the chosen day in view', () => {
  const strip = { size: 54, gap: 8, visible: 400, count: 12, padStart: 16, padEnd: 16 };
  it('leaves the first day where it is', () => {
    expect(dayScrollOffset({ ...strip, index: 0 })).toBe(0);
  });
  it('centres a middle day', () => {
    expect(dayScrollOffset({ ...strip, index: 6 })! + 400 / 2).toBe(16 + 6 * 62 + 54 / 2);
  });
  it('stops at the end with the last day fully visible', () => {
    const offset = dayScrollOffset({ ...strip, index: 11 })!;
    expect(offset).toBe(16 + 12 * 62 + 16 - 400);
    expect(16 + 11 * 62 + 54).toBeLessThanOrEqual(offset + 400);
  });
  it('does not scroll a short row, or before the size is known', () => {
    expect(dayScrollOffset({ ...strip, count: 3, index: 2 })).toBe(0);
    expect(dayScrollOffset({ ...strip, visible: 0, index: 0 })).toBeNull();
  });
});
