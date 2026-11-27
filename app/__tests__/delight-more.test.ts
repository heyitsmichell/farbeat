import { letterState, parseUnlockDate, unlockHint } from '../src/lib/delight/letters';
import { derive, isMerged } from '../src/sync/presence';
import { buildWidgetTimeline, type WidgetProps } from '../src/lib/time';
import { planeAsset } from '../src/lib/delight/plane';
import { needsRemint } from '../src/widgets/credentials';

jest.mock('expo-secure-store', () => ({}));
jest.mock('expo-constants', () => ({ expoConfig: {} }));
jest.mock('../src/lib/supabase', () => ({ supabase: {} }));
jest.mock('../src/lib/data', () => ({ newId: () => 'id' }));
jest.mock('../modules/couple-widget-actions', () => ({ setWidgetCredentials: jest.fn(), clearWidgetCredentials: jest.fn() }));

const me = 'u1'; const them = 'u2';
const base = { author_id: them, recipient_id: me, unlock_at: null as string | null, opened_at: null as string | null };

test('letter states', () => {
  const now = new Date('2026-05-01T12:00:00Z');
  expect(letterState({ ...base, author_id: me, recipient_id: them, unlock_type: 'date' }, me, now)).toBe('mine');
  expect(letterState({ ...base, unlock_type: 'feeling' }, me, now)).toBe('ready');
  expect(letterState({ ...base, unlock_type: 'date', unlock_at: '2026-06-01T00:00:00Z' }, me, now)).toBe('sealed');
  expect(letterState({ ...base, unlock_type: 'date', unlock_at: '2026-04-01T00:00:00Z' }, me, now)).toBe('ready');
  expect(letterState({ ...base, unlock_type: 'reunion' }, me, now)).toBe('sealed');
  expect(letterState({ ...base, unlock_type: 'reunion', opened_at: '2026-04-01T00:00:00Z' }, me, now)).toBe('opened');
  expect(unlockHint({ ...base, unlock_type: 'date', unlock_at: '2026-05-04T12:00:00Z' }, now)).toBe('Opens in 3 days');
});
test('parseUnlockDate validates', () => {
  const now = new Date('2026-05-01T12:00:00Z');
  expect(parseUnlockDate('2026-12-25', now)).not.toBeNull();
  expect(parseUnlockDate('2026-02-30', now)).toBeNull();
  expect(parseUnlockDate('2025-01-01', now)).toBeNull();
  expect(parseUnlockDate('soon', now)).toBeNull();
});
test('presence merge requires both holding (state based)', () => {
  expect(isMerged(true, true)).toBe(true);
  expect(derive({ [me]: [{ holding: true }], [them]: [{ holding: true }] }, me, true).merged).toBe(true);
  expect(derive({ [me]: [{ holding: true }], [them]: [{ holding: false }] }, me, true)).toEqual({ me: true, partner: false, merged: false, partnerOnline: true });
  expect(derive({ [me]: [{ holding: true }] }, me, true).partnerOnline).toBe(false);
});
test('widget timeline recomputes sky phase and plane step per entry', () => {
  const props = { partnerName: 'A', vibe: null, vibeLabel: '', note: null, partnerTime: '', partnerTzLabel: '', isSleeping: false, countdownDays: null, reunionTitle: null, updatedAtMs: 0, stale: false } as WidgetProps;
  const now = new Date('2026-03-20T00:00:00Z');
  const tl = buildWidgetTimeline(now, props, 'UTC', null, '23:00', '07:00', {
    sky: { lat: 0, lon: 0, condition: 'rain' },
    plane: { startedAt: '2026-03-20T00:00:00Z', visitAt: '2026-03-21T00:00:00Z' },
  });
  expect(tl).toHaveLength(96);
  expect(tl[0].props.skyAsset).toBe('sky-night-rain');
  expect(new Set(tl.map((e) => e.props.skyPhase))).toEqual(new Set(['night', 'dawn', 'day', 'dusk']));
  expect(tl[0].props.planeStep).toBe(0);
  expect(tl[48].props.planeStep).toBe(10);
  expect(tl[95].props.planeStep).toBe(19);
  expect(planeAsset(7)).toBe('plane-07');
});
test('widget token re-mint policy', () => {
  expect(needsRemint(null)).toBe(true);
  expect(needsRemint(Date.now() - 81 * 86_400_000)).toBe(true);
  expect(needsRemint(Date.now() - 10 * 86_400_000)).toBe(false);
});
