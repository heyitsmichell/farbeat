import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import { useGameActions as useGuessActions, useTouchPatternActions } from '../src/lib/moments4bHooks';
import { useGameActions } from '../src/lib/gamesHooks';
import { SongCard } from '../src/components/SongCard';

const mockRpc = jest.fn();
let mockCache: unknown;
jest.mock('../src/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a) } }));
jest.mock('../src/lib/AppProvider', () => ({ useAuth: () => ({ session: { user: { id: 'me' } } }), useMyCouple: () => ({ data: { couple: { id: 'c' } } }) }));
jest.mock('@tanstack/react-query', () => ({
  useQuery: () => ({}),
  useQueryClient: () => ({ invalidateQueries: () => {}, getQueryData: () => mockCache }),
  useMutation: (o: { mutationFn: (v: unknown) => Promise<unknown>; onSuccess?: (r: unknown) => void }) => ({ isPending: false, mutateAsync: async (v: unknown) => { const r = await o.mutationFn(v); o.onSuccess?.(r); return r; } }),
}));
jest.mock('../src/lib/data', () => { let n = 0; return { newId: () => `id-${++n}`, queueRpc: jest.fn() }; });
jest.mock('../src/sync/realtime', () => ({ qk: new Proxy({}, { get: () => () => ['k'] }), onCoupleEvent: () => () => {} }));
jest.mock('../modules/couple-haptics', () => ({ playPattern: () => true }));
jest.mock('expo-haptics', () => ({}));
jest.mock('../src/lib/mmkv', () => ({ prefs: {} }));
jest.mock('../src/lib/prefsSync', () => ({}));
jest.mock('../src/lib/phase1', () => ({
  useSongs: () => ({ songs: [] }),
  useSongActions: () => ({ mark: () => Promise.reject(new Error('Network request failed')) }),
}));
jest.mock('../src/lib/songs', () => ({ openLabel: () => 'Open', songForToday: () => ({ id: 's', title: 'T', provider: 'spotify' }) }));
jest.mock('../src/components/icons', () => ({ MusicNoteIcon: () => null }));
jest.mock('../src/ui', () => ({ Card: 'Card', PressableScale: 'PressableScale' }));
jest.mock('../src/theme/useTheme', () => ({ useTheme: () => ({ c: {} }) }));

function hook<T>(use: () => T): T {
  let out!: T;
  function Probe() { out = use(); return null; }
  act(() => { create(createElement(Probe)); });
  return out;
}
const lost = () => mockRpc.mockResolvedValueOnce({ data: null, error: new Error('lost') });
const ids = (key: string) => mockRpc.mock.calls.map((c) => c[1][key]);
beforeEach(() => { mockCache = undefined; mockRpc.mockReset().mockResolvedValue({ data: {}, error: null }); });

async function check(send: (input: string) => Promise<unknown>, key: string) {
  lost(); await expect(send('a')).rejects.toThrow('lost');
  lost(); await expect(send('a')).rejects.toThrow('lost');
  lost(); await expect(send('b')).rejects.toThrow('lost');
  await send('b');
  await send('b');
  const [a1, a2, b1, b2, b3] = ids(key);
  expect(a2).toBe(a1);
  expect(b1).not.toBe(a1);
  expect(b2).toBe(b1);
  expect(b3).not.toBe(b2);
}

it('guess: retry keeps the id', async () => {
  const h = hook(useGuessActions);
  await check((q) => h.start({ questionId: q, choice: 0 }), 'p_client_id');
});
it('touch pattern: retry keeps the id', async () => {
  const h = hook(useTouchPatternActions);
  await check((name) => h.save({ name, color: 'blush', pattern: [] }), 'p_id');
});
it('game start: retry keeps the id', async () => {
  const h = hook(useGameActions);
  await check((line) => h.start('story', undefined, { line }), 'p_client_id');
});
it('a round or game that already ended does not get its id reused', async () => {
  const guess = hook(useGuessActions);
  const game = hook(useGameActions);
  for (const send of [() => guess.start({ questionId: 'q', choice: 0 }), () => game.start('story')]) {
    mockRpc.mockClear(); mockCache = undefined;
    lost(); await expect(send()).rejects.toThrow('lost');
    mockCache = [{ id: ids('p_client_id')[0], status: 'done' }];
    await send();
    const [first, second] = ids('p_client_id');
    expect(second).not.toBe(first);
  }
});
it('Later shows the failure message', async () => {
  let tree!: ReturnType<typeof create>;
  act(() => { tree = create(createElement(SongCard, { partnerName: 'Sam' })); });
  const later = tree.root.findAll((n) => n.props.accessibilityLabel === 'Later. It stays in Our soundtrack')[0];
  await act(async () => { later.props.onPress(); });
  expect(JSON.stringify(tree.toJSON())).toContain('That didn’t go through');
});
