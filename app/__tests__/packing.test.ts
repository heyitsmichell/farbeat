jest.mock('../src/lib/supabase', () => ({ supabase: { rpc: jest.fn(), auth: { getSession: jest.fn() } } }));
import { supabase } from '../src/lib/supabase';
import { packError, packQueue, sortPack, withPendingPack, type PackKind } from '../src/lib/packing';
import type { VisitItem } from '../src/lib/visitApi';

const rpc = supabase.rpc as unknown as jest.Mock;
const getSession = supabase.auth.getSession as unknown as jest.Mock;
const signedIn = (id: string) => getSession.mockResolvedValue({ data: { session: { user: { id } } } });
const item = (id: string, kind: VisitItem['kind'], over: Partial<VisitItem> = {}): VisitItem => ({
  id, visit_id: 'v', couple_id: 'c', kind, owner_id: kind === 'pack' ? 'me' : null, created_by: 'me', body: id,
  day: null, done: false, position: 1, created_at: '2026-12-01T00:00:00Z', ...over,
});
const saved = (args: { p_id: string; p_kind: PackKind; p_body: string }) => ({ data: item(args.p_id, args.p_kind, { body: args.p_body }), error: null });

beforeEach(() => { rpc.mockReset(); getSession.mockReset(); });

describe('packing lists', () => {
  it('keeps each list to itself: open first, then done, by position, then created', () => {
    const items = [
      item('done', 'pack', { done: true, position: 0 }), item('late', 'pack', { position: 2, created_at: '2026-12-03T00:00:00Z' }),
      item('early', 'pack', { position: 2 }), item('first', 'pack', { position: 1 }),
      item('theirs', 'pack', { owner_id: 'them' }), item('shared', 'shared_pack'), item('idea', 'idea'),
    ];
    expect(sortPack(items, 'pack', 'me').map((i) => i.id)).toEqual(['first', 'early', 'late', 'done']);
    expect(sortPack(items, 'shared_pack', 'me').map((i) => i.id)).toEqual(['shared']);
  });

  it('shows pending rows in their own list, private ones owned by me', () => {
    const pending = [{ id: 'n', visitId: 'v', body: 'Socks', at: '2026-12-02T00:00:00Z' }, { id: 'x', visitId: 'other', body: 'No', at: '' }];
    const items = [item('a', 'pack', { position: 4 }), item('b', 'shared_pack', { position: 9 })];
    const mine = withPendingPack(items, pending, 'pack', 'v', 'me');
    expect(mine[2]).toMatchObject({ id: 'n', kind: 'pack', owner_id: 'me', position: 5 });
    expect(mine).toHaveLength(3);
    expect(sortPack(mine, 'shared_pack', 'me').map((i) => i.id)).toEqual(['b']);
    expect(withPendingPack(items, pending, 'shared_pack', 'v', 'me')[2]).toMatchObject({ kind: 'shared_pack', owner_id: null, position: 10 });
  });

  it('saves with the list’s own kind and no day', async () => {
    signedIn('u1');
    rpc.mockImplementation(async (_name, args) => saved(args));
    await packQueue('pack', 'u1').add('v', 'Camera', () => {});
    await packQueue('shared_pack', 'u1').add('v', 'Adapter', () => {});
    expect(rpc.mock.calls.map(([name, a]) => [name, a.p_kind, a.p_body, a.p_day])).toEqual([
      ['visit_item_add', 'pack', 'Camera', null], ['visit_item_add', 'shared_pack', 'Adapter', null],
    ]);
  });

  it('keeps a failed private item out of the shared list and retries it with the same id', async () => {
    signedIn('u2');
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'offline' } });
    const mine = packQueue('pack', 'u2');
    expect((await mine.add('v', 'Present', () => {})).ok).toBe(false);
    const id = mine.getState().failed[0].id;
    expect(packQueue('shared_pack', 'u2').getState()).toEqual({ pending: [], failed: [] });
    expect(packQueue('pack', 'u3').getState().failed).toEqual([]);
    rpc.mockImplementation(async (_name, args) => saved(args));
    expect((await packQueue('pack', 'u2').add('v', 'Present', () => {})).ok).toBe(true);
    expect(rpc.mock.calls[1][1].p_id).toBe(id);
    expect(mine.getState().failed).toEqual([]);
  });

  it('forgets a failure the server turns out to have', async () => {
    signedIn('u4');
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'lost reply' } });
    const q = packQueue('shared_pack', 'u4');
    await q.add('v', 'Swimsuits', () => {});
    expect(q.settle([q.getState().failed[0].id])).toHaveLength(1);
    expect(q.getState().failed).toEqual([]);
  });

  it('never sends one account’s item while another is signed in, or nobody is', async () => {
    const q = packQueue('pack', 'u5');
    signedIn('u6');
    expect((await q.add('v', 'Ring', () => {})).ok).toBe(false);
    getSession.mockResolvedValue({ data: { session: null } });
    expect((await q.add('v', 'Ring', () => {})).ok).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
    expect(q.getState().failed).toHaveLength(1);
  });

  it('says when a list is full', () => {
    expect(packError({ message: 'LIMIT_REACHED' })).toBe('That list is full at 100. Remove one to add another.');
    expect(packError({ message: 'NOT_FOUND' })).toBe('That one is gone now.');
  });
});
