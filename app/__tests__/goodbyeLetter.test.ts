import { detailView, letterState, recipientRow, UNLOCK_LABELS, unlockHint, unlockLabel, type LetterMeta } from '../src/lib/delight/letters';
import { letterPage, opensLine, sealOnce, showLetterRow, type SealIo } from '../src/lib/goodbyeLetter';

const now = new Date('2026-12-24T04:00:00Z');
const leave = '2027-01-02T03:15:00Z'; // 11:15 am in Singapore

describe('what the page shows', () => {
  test('each state and the border at the leave time', () => {
    expect(letterPage(null, now)).toBe('no_visit');
    expect(letterPage({ leave_at: null }, now)).toBe('no_leave');
    expect(letterPage({ leave_at: leave }, now)).toBe('write');
    expect(letterPage({ leave_at: leave }, new Date(Date.parse(leave) - 1))).toBe('write');
    expect(letterPage({ leave_at: leave }, new Date(leave))).toBe('ended');
  });
});

describe('the letter row on the goodbye tile', () => {
  test('gone once goodbye has passed, unless I sealed one', () => {
    const visit = { leave_at: leave };
    expect(showLetterRow(visit, false, now)).toBe(true);
    expect(showLetterRow(visit, false, new Date(leave))).toBe(false);
    expect(showLetterRow(visit, true, new Date(leave))).toBe(true);
  });
});

describe('the opens line', () => {
  test('place time alone when my clock reads the same', () => {
    expect(opensLine(leave, 'Asia/Singapore', 'Asia/Singapore', false, now)).toBe('Opens after Sat, Jan 2 · 11:15 am');
    expect(opensLine(leave, 'Asia/Singapore', 'Asia/Kuala_Lumpur', false, now)).toBe('Opens after Sat, Jan 2 · 11:15 am');
  });
  test('names the city when my time differs', () => {
    expect(opensLine(leave, 'Asia/Singapore', 'Europe/Lisbon', false, now)).toBe('Opens after Sat, Jan 2 · 11:15 am in Singapore');
  });
  test('24 hour clock, and a zone without a city', () => {
    expect(opensLine(leave, 'Etc/GMT-8', 'Europe/Lisbon', true, now)).toBe('Opens after Sat, Jan 2 · 11:15 there');
  });
});

describe('sealing and retrying under one id', () => {
  const lost = new Error('network');
  function server(start: { body: string | null } | null = null) {
    const state = { letter: start, creates: 0, bodies: 0 };
    const io: SealIo = {
      find: async () => state.letter,
      create: async () => { state.creates += 1; state.letter = { body: 'hello' }; },
      addBody: async () => { state.bodies += 1; state.letter = { body: 'hello' }; },
    };
    return { state, io };
  }

  test('a first try creates without looking', async () => {
    const { state, io } = server();
    const find = jest.spyOn(io, 'find');
    await expect(sealOnce(false, 'hello', io)).resolves.toBe('sealed');
    expect(state.creates).toBe(1);
    expect(find).not.toHaveBeenCalled();
  });
  test('saved, but the reply was lost: counted as sealed', async () => {
    const { state, io } = server();
    io.create = async () => { state.letter = { body: 'hello' }; throw lost; };
    await expect(sealOnce(false, 'hello', io)).resolves.toBe('sealed');
  });
  test('nothing saved: the error comes back, also when looking fails', async () => {
    const { io } = server();
    io.create = async () => { throw lost; };
    await expect(sealOnce(false, 'hello', io)).rejects.toBe(lost);
    io.find = async () => { throw new Error('offline'); };
    await expect(sealOnce(false, 'hello', io)).rejects.toBe(lost);
  });
  test('a retry that finds the letter does not send it again', async () => {
    const { state, io } = server({ body: 'hello' });
    await expect(sealOnce(true, 'hello', io)).resolves.toBe('sealed');
    await expect(sealOnce(true, 'other words', io)).resolves.toBe('sealed_earlier');
    expect(state.creates + state.bodies).toBe(0);
  });
  test('a retry that finds only the envelope adds the words', async () => {
    const { state, io } = server({ body: null });
    await expect(sealOnce(true, 'hello', io)).resolves.toBe('sealed');
    expect(state).toMatchObject({ creates: 0, bodies: 1 });
  });
  test('a retry that finds nothing creates again', async () => {
    const { state, io } = server();
    await expect(sealOnce(true, 'hello', io)).resolves.toBe('sealed');
    expect(state.creates).toBe(1);
  });
  test('a retry that cannot look sends nothing', async () => {
    const { state, io } = server();
    io.find = async () => { throw lost; };
    await expect(sealOnce(true, 'hello', io)).rejects.toBe(lost);
    expect(state.creates).toBe(0);
  });
});

describe('after_visit in Letters', () => {
  const letter: LetterMeta = { author_id: 'mika', recipient_id: 'me', unlock_type: 'after_visit', unlock_at: null, opened_at: null };
  test('locked for the reader, with no date, and the server is asked on its page', () => {
    expect(letterState(letter, 'me', now)).toBe('sealed');
    expect(unlockHint(letter, now)).toBe('Opens after goodbye');
    expect(recipientRow(letter, 'me', 'Mika', now)).toEqual({ sealed: true, canOpen: true, line: 'From Mika · opens after goodbye', sheet: null });
    expect(detailView(letter, 'me', now)).toBe('reveal');
  });
  test('opened and own letters are readable', () => {
    expect(detailView({ ...letter, opened_at: leave }, 'me', now)).toBe('letter');
    expect(detailView(letter, 'mika', now)).toBe('letter');
  });
  test('has a label but is not a choice in Write a letter', () => {
    expect(unlockLabel('after_visit')).toBe('After goodbye');
    expect(Object.keys(UNLOCK_LABELS)).not.toContain('after_visit');
  });
});
