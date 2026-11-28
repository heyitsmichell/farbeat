jest.mock('../src/lib/supabase', () => ({ supabase: {} }));
import { callWindow } from '../src/lib/callWindow';
import { keysFor, EVENTS } from '../src/sync/realtime';
import { ERROR_COPY, friendlyError } from '../src/lib/errors';
import {
  callBoard, clockOffset, countdownView, formatTimer, parseCallProposal, parseDoodleEvent, parseMissionDone, parseRitualEvent,
  parseVoicePlayed, parseVoiceReady, parseWatchCountdown, parseWatchItemEvent, proposalState, ringProgress, ritualElapsedSec,
  ritualEarnsCargo, ritualLine, ritualPhase, sortWatch, suggestSlots, windowInBothZones, type CallProposal, type RitualSession, type WatchItem,
} from '../src/lib/together';

const prop = (o: Partial<CallProposal> = {}): CallProposal => ({ id: 'p1', proposer_id: 'mika', recipient_id: 'sam', at: '2026-11-27T12:00:00Z', note: null, status: 'pending', created_at: '2026-11-27T00:00:00Z', responded_at: null, ...o });

describe('realtime registry', () => {
  it('registers every v2 event with a key', () => {
    for (const e of ['voice_ready', 'voice_played', 'call_proposal', 'watch_countdown', 'watch_item', 'ritual', 'mission_done', 'doodle'] as const) {
      expect(EVENTS).toContain(e);
      expect(keysFor(e, 'c1').length).toBeGreaterThan(0);
    }
    expect(keysFor('ritual', 'c1')).toContainEqual(['cargo', 'c1']);
  });
  it('has friendly copy for new codes', () => {
    for (const c of ['INVALID_TIME', 'CALL_EXPIRED', 'RITUAL_OPEN', 'WISH_LIMIT', 'INVALID_SVG', 'SWAP_LIMIT']) expect(ERROR_COPY[c]).toBeTruthy();
    expect(friendlyError({ message: 'CALL_EXPIRED' })).toMatch(/passed/);
  });
});

describe('countdown math', () => {
  const starts = Date.parse('2026-11-27T10:00:05Z');
  it('derives server offset from the RPC reply (starts_at = server now + 5 s)', () => {
    // local clock is 2 s behind the server; request round trip 200 ms
    const serverNow = starts - 5000; const local = serverNow - 2000;
    expect(clockOffset(starts, local - 100, local + 100)).toBe(2000);
  });
  it('walks ready, 3, 2, 1, play, done on the server clock', () => {
    const off = 2000; // local = server - 2 s
    const at = (serverMsBefore: number) => countdownView(starts, starts - serverMsBefore - off, off);
    expect(at(4500).phase).toBe('ready');
    expect(at(2999)).toMatchObject({ phase: 'count', n: 3 });
    expect(at(2000)).toMatchObject({ phase: 'count', n: 2 });
    expect(at(1000)).toMatchObject({ phase: 'count', n: 1 });
    expect(at(1)).toMatchObject({ phase: 'count', n: 1 });
    expect(at(0).phase).toBe('play');
    expect(at(-2999).phase).toBe('play');
    expect(at(-3000).phase).toBe('done');
  });
  it('two phones with different local clocks agree', () => {
    const a = countdownView(starts, starts - 1500 - 3000, 3000); // phone A 3 s behind
    const b = countdownView(starts, starts - 1500 + 4000, -4000); // phone B 4 s ahead
    expect(a.n).toBe(b.n);
    expect(a.remainingMs).toBe(b.remainingMs);
  });
  it('ring goes 1 to 0', () => {
    expect(ringProgress(countdownView(starts, starts - 6000))).toBe(1);
    expect(ringProgress(countdownView(starts, starts - 1500))).toBeCloseTo(0.5);
    expect(ringProgress(countdownView(starts, starts + 10))).toBe(0);
  });
});

describe('call proposals', () => {
  const now = new Date('2026-11-27T10:00:00Z');
  it('derives status', () => {
    expect(proposalState(prop(), now)).toBe('pending');
    expect(proposalState(prop({ at: '2026-11-27T09:00:00Z' }), now)).toBe('expired');
    expect(proposalState(prop({ status: 'accepted', at: '2026-11-27T08:30:00Z' }), now)).toBe('past');
    expect(proposalState(prop({ status: 'accepted', at: '2026-11-27T09:30:00Z' }), now)).toBe('accepted');
    expect(proposalState(prop({ status: 'declined' }), now)).toBe('declined');
  });
  it('builds the board for me', () => {
    const list = [prop(), prop({ id: 'p2', proposer_id: 'sam', recipient_id: 'mika', at: '2026-11-28T12:00:00Z' }), prop({ id: 'p3', at: '2026-11-27T01:00:00Z' }), prop({ id: 'p4', status: 'accepted', at: '2026-11-29T12:00:00Z' })];
    const b = callBoard(list, 'sam', now);
    expect(b.incoming?.id).toBe('p1');
    expect(b.mine?.id).toBe('p2');
    expect(b.accepted?.id).toBe('p4');
    expect(callBoard([], 'sam', now)).toEqual({ incoming: null, mine: null, accepted: null });
  });
});

describe('call slots', () => {
  // Sam Singapore (UTC+8), Mika Lisbon (UTC+0 in winter). 2026-11-27 10:00Z = 6 pm Singapore, 10 am Lisbon.
  const now = new Date('2026-11-27T10:00:00Z');
  const me = { tz: 'Asia/Singapore', sleepStart: '23:30', sleepEnd: '07:30' };
  const them = { tz: 'Europe/Lisbon', sleepStart: '23:00', sleepEnd: '07:00' };
  const w = callWindow(now, me, them);
  it('suggests 3-4 half-hour slots inside the shared window, in both clocks', () => {
    const s = suggestSlots(now, w, me.tz, them.tz);
    expect(s.length).toBeGreaterThanOrEqual(3);
    expect(s.length).toBeLessThanOrEqual(4);
    for (const x of s) {
      expect(x.at.getTime()).toBeGreaterThan(now.getTime());
      expect(x.label).toMatch(/^\d{1,2}(:\d\d)? (am|pm)$/);
    }
    expect(s[0].label).toBe('6:30 pm');
    expect(s[0].partnerLabel).toBe('10:30 am');
  });
  it('writes the best window on both clocks', () => {
    const b = windowInBothZones(now, w, me.tz, them.tz);
    expect(b).not.toBeNull();
    expect(b!.mine).toMatch(/pm|am/);
  });
  it('24-hour mode formats slots and windows as HH:mm', () => {
    const s = suggestSlots(now, w, me.tz, them.tz, 4, true);
    expect(s[0].label).toBe('18:30');
    expect(s[0].partnerLabel).toBe('10:30');
    for (const x of s) expect(x.label).toMatch(/^\d\d:\d\d$/);
    expect(windowInBothZones(now, w, me.tz, them.tz, true)!.mine).toMatch(/^\d\d:\d\d–\d\d:\d\d$/);
  });
  it('returns nothing without overlap', () => {
    expect(suggestSlots(now, { ...w, shared: [], best: null }, me.tz, them.tz)).toEqual([]);
  });
});

describe('ritual timer', () => {
  const r = (o: Partial<RitualSession> = {}): RitualSession => ({ id: 'r1', kind: 'tea', started_by: 'mika', started_at: '2026-11-27T10:00:00Z', joined_by: null, joined_at: null, ended_at: null, ...o });
  it('phases', () => {
    expect(ritualPhase(null)).toBe('none');
    expect(ritualPhase(r())).toBe('waiting');
    expect(ritualPhase(r({ joined_at: '2026-11-27T10:01:00Z' }))).toBe('together');
    expect(ritualPhase(r({ ended_at: '2026-11-27T10:05:00Z' }))).toBe('ended');
  });
  it('counts from joined_at, caps at ended_at', () => {
    const j = '2026-11-27T10:01:00Z';
    expect(ritualElapsedSec(r(), Date.parse(j))).toBe(0);
    expect(ritualElapsedSec(r({ joined_at: j }), Date.parse('2026-11-27T10:07:12Z'))).toBe(372);
    expect(ritualElapsedSec(r({ joined_at: j, ended_at: '2026-11-27T10:03:00Z' }), Date.parse('2026-11-27T11:00:00Z'))).toBe(120);
  });
  it('formats and gates cargo at 60 s', () => {
    expect(formatTimer(372)).toBe('06:12');
    expect(formatTimer(3725)).toBe('1:02:05');
    expect(ritualEarnsCargo(59)).toBe(false);
    expect(ritualEarnsCargo(60)).toBe(true);
  });
  it('hub line', () => {
    expect(ritualLine(r(), 'sam', 'Mika')).toBe('Mika started tea. Tap in');
    expect(ritualLine(r({ started_by: 'sam' }), 'sam', 'Mika')).toBe('Waiting for Mika');
    expect(ritualLine(null, 'sam', 'Mika')).toBe('Tea, a song, the moon');
  });
});

describe('watch list', () => {
  const w = (id: string, status: WatchItem['status'], position: number): WatchItem => ({ id, added_by: 'x', title: id, note: null, status, position, created_at: `2026-11-27T0${position}:00:00Z`, updated_at: '' });
  it('sorts watching, queued, watched', () => {
    expect(sortWatch([w('a', 'watched', 0), w('b', 'queued', 2), w('c', 'watching', 3), w('d', 'queued', 1)]).map((i) => i.id)).toEqual(['c', 'd', 'b', 'a']);
  });
});

describe('payload parsers', () => {
  it('parses good payloads and rejects bad ones', () => {
    expect(parseVoiceReady({ id: 'v', sender_id: 's', recipient_id: 'r', deliver_after: 't', state: 'ready' })?.state).toBe('ready');
    expect(parseVoiceReady({ id: 'v', state: 'nope' })).toBeNull();
    expect(parseVoicePlayed({ id: 'v', recipient_id: 'r', played_at: 't' })?.playedAt).toBe('t');
    expect(parseCallProposal({ id: 'c', proposer_id: 'p', at: 't', note: null, status: 'pending', replaces: 'old' })).toMatchObject({ status: 'pending', replaces: 'old', note: null });
    expect(parseCallProposal({ id: 'c', proposer_id: 'p', at: 't', status: 'weird' })).toBeNull();
    expect(parseWatchCountdown({ item_id: 'i', starts_at: '2026-11-27T10:00:05Z', started_by: 'u' })?.itemId).toBe('i');
    expect(parseWatchCountdown({ item_id: 'i', starts_at: 'garbage', started_by: 'u' })).toBeNull();
    expect(parseWatchItemEvent({ id: 'i', change: 'removed' })?.change).toBe('removed');
    expect(parseRitualEvent({ id: 'r', kind: 'moon', state: 'ended', cargo: 'moon_charm' })).toMatchObject({ kind: 'moon', cargo: 'moon_charm' });
    expect(parseRitualEvent({ id: 'r', kind: 'bath', state: 'ended' })).toBeNull();
    expect(parseMissionDone({ user_id: 'u', week_start: '2026-11-23' })?.weekStart).toBe('2026-11-23');
    expect(parseDoodleEvent({ id: 'd', sender_id: 's', kind: 'svg', caption: 'hi' })?.caption).toBe('hi');
    expect(parseDoodleEvent(null)).toBeNull();
  });
});

import { wakesAtLine as wakesAtLineC09 } from '../src/lib/together';
describe('wakesAtLine', () => {
  it('formats 12h and 24h', () => {
    expect(wakesAtLineC09('Mika', '07:30:00', false)).toBe('Mika wakes at 7:30 am');
    expect(wakesAtLineC09('Mika', '07:30', true)).toBe('Mika wakes at 07:30');
  });
  it('is null without sleep_end', () => { expect(wakesAtLineC09('Mika', null, false)).toBeNull(); });
});
