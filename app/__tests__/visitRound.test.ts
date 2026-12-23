import { createIdeaQueue, withPending } from '../src/lib/ideaQueue';
import { ARC_H, ARC_W, PLANE_POINTS, drawnPlaneT, splitArc } from '../src/lib/visitArc';
import { draftFromVisit, isDirty, profileState, withTraveler, type VisitFields } from '../src/lib/visitLogic';
import type { VisitItem } from '../src/lib/visitApi';

it('needs the profile itself, and shows a failure instead of waiting for ever', () => {
  expect(profileState({ timezone: 'Asia/Singapore' }, false, 'idle')).toBe('ready');
  expect(profileState({ timezone: 'Asia/Singapore' }, true, 'idle')).toBe('ready'); // cached, refetch failed
  expect(profileState(undefined, true, 'idle')).toBe('failed');
  expect(profileState(undefined, false, 'paused')).toBe('failed');
  expect(profileState(null, false, 'idle')).toBe('failed');
  expect(profileState(undefined, false, 'fetching')).toBe('loading');
});

describe('saved place when the traveller changes', () => {
  const zones = { mine: 'Asia/Singapore', theirs: 'Europe/Lisbon' };
  const row: VisitFields = { arrive_at: '2027-03-01T04:00:00Z', leave_at: null, traveler_id: 'me', title: null, place_label: 'Lisbon old town', place_tz: 'Europe/Lisbon', travel_note: null, status: 'booked' };
  const o = draftFromVisit(row, 'me', zones);

  it('clears it for the other direction and restores it on the way back', () => {
    const moved = withTraveler(o.draft, 'partner', zones, o);
    expect(moved.place).toBe('');
    const back = withTraveler(moved, 'me', zones, o);
    expect(back.place).toBe('Lisbon old town');
    expect(isDirty(back, o)).toBe(false);
  });
  it('keeps it for both, and still handles the other direction after both', () => {
    const both = withTraveler(o.draft, 'both', zones, o);
    expect(both.place).toBe('Lisbon old town');
    expect(withTraveler(both, 'partner', zones, o).place).toBe('');
    const viaBoth = withTraveler(withTraveler(o.draft, 'partner', zones, o), 'both', zones, o);
    expect(withTraveler(viaBoth, 'me', zones, o).place).toBe('Lisbon old town');
  });
  it('never touches a place typed (or emptied) in this session', () => {
    const typed = { ...o.draft, place: 'Porto' };
    expect(withTraveler(typed, 'partner', zones, o).place).toBe('Porto');
    const moved = { ...withTraveler(o.draft, 'partner', zones, o), place: 'Sentosa', placeCleared: undefined };
    expect(withTraveler(moved, 'me', zones, o).place).toBe('Sentosa');
    expect(withTraveler({ ...o.draft, place: '' }, 'me', zones, o).place).toBe('');
  });
  it('leaves a place saved for both alone', () => {
    const b = draftFromVisit({ ...row, traveler_id: null }, 'me', zones);
    expect(withTraveler(withTraveler(b.draft, 'me', zones, b), 'partner', zones, b).place).toBe('Lisbon old town');
  });
});

it('keeps the drawn plane inside the arc box at both ends', () => {
  for (const progress of [0, 0.5, 1]) {
    const { at, angle } = splitArc(drawnPlaneT(progress));
    const r = (angle * Math.PI) / 180;
    for (const [x, y] of PLANE_POINTS) {
      const px = at[0] + x * Math.cos(r) - y * Math.sin(r);
      const py = at[1] + x * Math.sin(r) + y * Math.cos(r);
      expect(px).toBeGreaterThan(1);
      expect(px).toBeLessThan(ARC_W - 1);
      expect(py).toBeGreaterThan(1);
      expect(py).toBeLessThan(ARC_H - 1);
    }
  }
});

describe('idea queue', () => {
  const rowFor = (id: string, visitId: string, body: string): VisitItem => ({ id, visit_id: visitId, couple_id: 'c', kind: 'idea', owner_id: null, created_by: 'me', body, day: null, done: false, position: 1, created_at: '2027-01-01' });
  function setup() {
    const calls: { id: string; body: string; ok: () => void; fail: () => void }[] = [];
    let n = 0;
    const queue = createIdeaQueue((id, visitId, body) => new Promise<VisitItem>((res, rej) => {
      calls.push({ id, body, ok: () => res(rowFor(id, visitId, body)), fail: () => rej(new Error('offline')) });
    }), () => `id${++n}`);
    return { queue, calls };
  }
  const tick = () => new Promise((r) => setImmediate(r));

  it('shows ideas at once and saves them in order', async () => {
    const { queue, calls } = setup();
    const saved: string[] = [];
    void queue.add('v', 'one', (r) => saved.push(r.body));
    const two = queue.add('v', 'two', (r) => saved.push(r.body));
    expect(withPending([rowFor('old', 'v', 'old')], queue.getState().pending, 'v', 'me').map((i) => i.body)).toEqual(['old', 'one', 'two']);
    await tick();
    expect(calls.map((c) => c.body)).toEqual(['one']);
    calls[0].ok(); await tick();
    expect(calls.map((c) => c.body)).toEqual(['one', 'two']);
    calls[1].ok();
    await two;
    expect(saved).toEqual(['one', 'two']);
    expect(queue.getState()).toEqual({ pending: [], failed: [] });
  });
  it('keeps a failed idea, carries on, and retries with the same id', async () => {
    const { queue, calls } = setup();
    const one = queue.add('v', 'one', () => {});
    void queue.add('v', 'two', () => {});
    await tick();
    calls[0].fail();
    expect((await one).ok).toBe(false);
    await tick();
    expect(calls[1].body).toBe('two');
    expect(queue.getState().failed.map((f) => f.body)).toEqual(['one']);
    calls[1].ok(); await tick();
    void queue.add('v', 'one', () => {});
    await tick();
    expect(calls[2].id).toBe(calls[0].id);
    expect(queue.getState().failed).toEqual([]);
  });
  it('forgets a failure the server turns out to have', async () => {
    const { queue, calls } = setup();
    const one = queue.add('v', 'one', () => {});
    await tick();
    calls[0].fail(); await one;
    expect(queue.settle(['other'])).toEqual([]);
    expect(queue.settle(['id1']).map((f) => f.body)).toEqual(['one']);
    expect(queue.getState().failed).toEqual([]);
  });
  it('does not show a placeholder twice once the row is fetched', () => {
    expect(withPending([rowFor('a', 'v', 'x')], [{ id: 'a', visitId: 'v', body: 'x', at: '2027-01-01' }], 'v', 'me')).toHaveLength(1);
  });
});
