import {
  featureRoute, finishedAt, formatTimer, movedByPartner, presenceOf, readDraft, savedByOther, savedNote, saveTooLate,
  sessionView, stampSession, timerView, whoGoesFirst, withStep, isSession, endsAt, checkPhoto, draftKey, saveAsideKey, PHOTO_MAX_BYTES,
} from '../src/lib/dateLive';
import type { DateSession, DateStep } from '../src/lib/datesApi';
import { datesLive } from '../src/i18n/datesLive';

const step = (p: Partial<DateStep> = {}): DateStep => ({ title: 'A', body: null, kind: 'do', seconds: null, feature: null, first: null, ...p });
const T0 = Date.parse('2026-12-24T12:00:00Z');
const iso = (offsetS: number) => new Date(T0 + offsetS * 1000).toISOString();
const base = (p: Partial<DateSession> = {}): DateSession => ({
  id: 's', kit_id: 'k', title: 'T', minutes: 30, steps: [step({ kind: 'timer', seconds: 120 }), step(), step()],
  step: 1, step_by: null, step_at: null, step_count: 3, timer_ends_at: null, timer_left_s: null, server_now: iso(0),
  started_at: iso(0), ends_at: iso(7200), finished_at: null, me_ready: false, partner_ready: false, saved: false, ...p,
});
const live = (p: Partial<DateSession> = {}, phone = T0) => stampSession(base(p), phone, phone);

describe('server clock and timer', () => {
  it('corrects a phone clock that is wrong', () => {
    const phone = T0 + 3_600_000; // an hour fast
    const s = live({ timer_ends_at: iso(90) }, phone);
    expect(s.offset_ms).toBe(-3_600_000);
    expect(timerView(s, phone + 30_000)).toEqual({ state: 'running', left: 60 });
  });
  it('takes the middle of the round trip', () => {
    expect(stampSession(base(), T0 - 1000, T0 + 1000).offset_ms).toBe(0);
  });
  it('is idle, paused, then done at zero', () => {
    expect(timerView(live(), T0)).toEqual({ state: 'idle', left: 120 });
    expect(timerView(live({ timer_left_s: 45 }), T0)).toEqual({ state: 'paused', left: 45 });
    expect(timerView(live({ timer_ends_at: iso(10) }), T0 + 11_000)).toEqual({ state: 'done', left: 0 });
    expect(formatTimer(605)).toBe('10:05');
  });
});

describe('which view', () => {
  it('ready, step, save', () => {
    expect(sessionView(live({ step: 0 }), T0)).toBe('ready');
    expect(sessionView(live(), T0)).toBe('step');
    expect(sessionView(live({ finished_at: iso(5) }), T0)).toBe('save');
  });
  it('the two hour window finishes it, with or without ends_at', () => {
    expect(sessionView(live(), T0 + 7_200_000)).toBe('save');
    expect(finishedAt(live(), T0 + 7_300_000)).toBe(T0 + 7_200_000);
    expect(endsAt(base({ ends_at: null }))).toBe(T0 + 7_200_000);
    expect(sessionView(live({ step: 0, started_at: null, ends_at: null }), T0)).toBe('ready');
  });
  it('saving closes a day later', () => {
    const s = live({ finished_at: iso(0) });
    expect(saveTooLate(s, T0 + 86_000_000)).toBe(false);
    expect(saveTooLate(s, T0 + 86_500_000)).toBe(true);
    expect(saveTooLate({ ...s, saved: true }, T0 + 86_500_000)).toBe(false);
  });
});

describe('steps', () => {
  it('moves optimistically, clears the timer and finishes past the last', () => {
    const next = withStep(live({ timer_left_s: 3 }), 2, 'me', T0);
    expect([next.step, next.step_by, next.timer_left_s]).toEqual([2, 'me', null]);
    expect(withStep(live({ step: 3 }), 4, 'me', T0).finished_at).toBe(iso(0));
    expect(withStep(live(), 0, 'me', T0).step).toBe(1);
  });
  it('announces only a move by the partner', () => {
    expect(movedByPartner(3, { step: 4, step_by: 'them' }, 'me')).toBe(4);
    expect(movedByPartner(3, { step: 4, step_by: 'me' }, 'me')).toBeNull();
    expect(movedByPartner(null, { step: 4, step_by: 'them' }, 'me')).toBeNull();
    expect(movedByPartner(0, { step: 1, step_by: 'them' }, 'me')).toBeNull();
    expect(movedByPartner(4, { step: 4, step_by: 'them' }, 'me')).toBeNull();
  });
  it('both phones name the same person first', () => {
    expect(whoGoesFirst('one', 'a', 'b')).toBe('me');
    expect(whoGoesFirst('one', 'b', 'a')).toBe('partner');
    expect(whoGoesFirst('other', 'a', 'b')).toBe('partner');
    expect(whoGoesFirst('other', 'b', 'a')).toBe('me');
    expect(whoGoesFirst(null, 'a', 'b')).toBeNull();
    expect(whoGoesFirst('one', 'a', null)).toBeNull();
  });
  it('hides the bucket button until its route exists', () => {
    expect(featureRoute('draw')).toBe('/draw-together');
    expect(featureRoute('letter')).toBe('/letters/compose');
    expect(featureRoute('bucket', false)).toBeNull();
    expect(featureRoute('bucket')).toBe('/vault/bucket');
    expect(featureRoute(null)).toBeNull();
  });
  it('tells a session from another answer', () => {
    expect(isSession(base())).toBe(true);
    expect(isSession({ ok: true })).toBe(false);
    expect(isSession(null)).toBe(false);
  });
});

describe('presence and saving', () => {
  it('knows not here yet from stepped away', () => {
    expect(presenceOf(null, false)).toBe('unknown');
    expect(presenceOf(false, false)).toBe('notYet');
    expect(presenceOf(true, true)).toBe('here');
    expect(presenceOf(false, true)).toBe('away');
    // Offline wins: the last thing we heard may be out of date.
    expect(presenceOf(true, true, true)).toBe('offline');
    expect(presenceOf(null, false, true)).toBe('offline');
  });
  it('keeps the same ids across a retry and survives a broken draft', () => {
    const first = readDraft(undefined, () => 'm1');
    const again = readDraft(JSON.stringify({ ...first, caption: 'hi', photo: { id: 'p', uri: 'file:x', mime: null }, tried: true }), () => 'm2');
    expect(again).toEqual({ memoryId: 'm1', caption: 'hi', photo: { id: 'p', uri: 'file:x', mime: null }, tried: true });
    expect(readDraft('{', () => 'm3').memoryId).toBe('m3');
  });
  it('says who saved first', () => {
    expect(savedByOther({ memory_id: 'x' }, 'mine')).toBe(true);
    expect(savedByOther({ memory_id: 'mine' }, 'mine')).toBe(false);
    expect(savedByOther(null, 'mine')).toBe(false);
    expect(savedNote(false, true, false)).toBeNull();
    expect(savedNote(true, true, false)).toBe('partner');
    expect(savedNote(true, true, true)).toBe('already');
    expect(savedNote(true, false, false)).toBe('already');
  });
});

describe('photo and put aside', () => {
  const bytes = (...b: number[]) => Uint8Array.from(b);
  it('knows JPEG and PNG by their signatures and nothing else', () => {
    expect(checkPhoto(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('jpg');
    expect(checkPhoto(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0))).toBe('png');
    expect(checkPhoto(bytes(0x89, 0x50, 0x4e, 0x47))).toBe('unsupported');
    expect(checkPhoto(bytes(0x47, 0x49, 0x46, 0x38))).toBe('unsupported');
    expect(checkPhoto(bytes())).toBe('unreadable');
  });
  it('limits the bytes actually read', () => {
    const big = new Uint8Array(PHOTO_MAX_BYTES + 1);
    big.set([0xff, 0xd8, 0xff]);
    expect(checkPhoto(big)).toBe('tooBig');
    expect(checkPhoto(big.subarray(0, PHOTO_MAX_BYTES))).toBe('jpg');
  });
  it('keeps "put aside" apart from the draft', () => {
    expect(saveAsideKey('s1')).toBe('dateSaveAside.s1');
    expect(saveAsideKey('s1')).not.toBe(draftKey('s1'));
  });
});

describe('copy', () => {
  it('has curly apostrophes and no em dashes', () => {
    for (const v of Object.values(datesLive)) expect(v).not.toMatch(/['\u2014]/);
  });
});
