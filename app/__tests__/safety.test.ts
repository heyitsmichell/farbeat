import { decideRoute, ROUTES, type GateInput } from '../src/gate';
import { NOTE_MAX, REASONS, reportArgs } from '../src/lib/safetyApi';
import { safety } from '../src/i18n/safety';
import { ERROR_COPY } from '../src/lib/errors';

jest.mock('../src/lib/supabase', () => ({ supabase: { rpc: jest.fn() } }));
jest.mock('../src/lib/AppProvider', () => ({ useAuth: jest.fn(), useMyCouple: jest.fn() }));
jest.mock('../src/lib/mmkv', () => ({ prefs: { getBool: jest.fn(), set: jest.fn(), getString: jest.fn() } }));

const unpaired: GateInput = { loading: false, signedIn: true, profileReady: true, needsProfile: false, coupleReady: true, coupleActive: false, segments: ['safety'], pendingInvite: null };

describe('safety without a partner', () => {
  it('stays open after a block and for someone whose partner left', () => {
    expect(decideRoute(unpaired)).toBeNull();
    expect(decideRoute({ ...unpaired, segments: ['safety', 'blocked'], partnerLeft: true })).toBeNull();
    expect(decideRoute({ ...unpaired, segments: ['safety'], pendingInvite: 'ABC234' })).toBeNull();
  });
  it('still needs an account', () => { expect(decideRoute({ ...unpaired, signedIn: false, seenWelcome: true })).toBe(ROUTES.logIn); });
  it('does not open the rest of Settings', () => { expect(decideRoute({ ...unpaired, segments: ['settings'] })).toBe(ROUTES.pair); });
});

describe('report arguments', () => {
  it('sends the item, never the couple, for an item', () => {
    expect(reportArgs('r1', { kind: 'letter', itemId: 'l1' }, null, '  hi ')).toEqual({ p_id: 'r1', p_kind: 'letter', p_item_id: 'l1', p_couple_id: null, p_reason: null, p_note: 'hi' });
  });
  it('sends the couple for a person, and no empty or over-long note', () => {
    expect(reportArgs('r1', { kind: 'person', coupleId: 'c1' }, 'other', '   ')).toMatchObject({ p_item_id: null, p_couple_id: 'c1', p_reason: 'other', p_note: null });
    expect(reportArgs('r1', { kind: 'person', coupleId: 'c1' }, 'other', 'x'.repeat(1200)).p_note).toHaveLength(NOTE_MAX);
  });
});

describe('safety copy', () => {
  it('has words for every reason and no em dash or straight apostrophe', () => {
    for (const r of REASONS) expect(safety.report[r]).toBeTruthy();
    expect(JSON.stringify(safety)).not.toMatch(/\u2014|[a-z]'[a-z]/);
  });
  it('tells the blocker how to undo it', () => { expect(ERROR_COPY.YOU_BLOCKED_THEM).toMatch(/unblock/); });
});
