import { shouldShowPaywall, type CoupleBilling } from '../src/lib/paywallState';

const now = new Date('2026-03-01T00:00:00Z');
const free: CoupleBilling = { is_premium: false, subscribed_by_user_id: null, subscription_expires_at: null };
const paidBy = (id: string, exp: string | null = '2026-04-01T00:00:00Z'): CoupleBilling => ({ is_premium: true, subscribed_by_user_id: id, subscription_expires_at: exp });

test('free couple shows purchase buttons', () => {
  const s = shouldShowPaywall(free, 'me', { now });
  expect(s).toEqual({ kind: 'purchase', showPurchaseButtons: true });
});
test('partner paid: unlocked by partner, no purchase buttons', () => {
  const s = shouldShowPaywall(paidBy('p'), 'me', { now, partnerDisplayName: 'Sam' });
  expect(s.kind).toBe('unlocked_by_partner');
  expect(s.showPurchaseButtons).toBe(false);
  expect((s as any).label).toContain('Included by Sam');
});
test('I paid: manage subscription', () => {
  const s = shouldShowPaywall(paidBy('me'), 'me', { now });
  expect(s.kind).toBe('manage');
  expect(s.showPurchaseButtons).toBe(false);
});
test('local entitlement active but couple not premium: Activating...', () => {
  const s = shouldShowPaywall(free, 'me', { now, myLocalEntitlementActive: true });
  expect(s.kind).toBe('activating');
  expect((s as any).label).toBe('Activating…');
  expect((s as any).shouldRefreshEntitlement).toBe(true);
});
test('expired premium is treated as not premium', () => {
  expect(shouldShowPaywall(paidBy('p', '2026-02-01T00:00:00Z'), 'me', { now }).kind).toBe('purchase');
});
test('null couple and no expiry', () => {
  expect(shouldShowPaywall(null, 'me', { now }).kind).toBe('purchase');
  expect(shouldShowPaywall(paidBy('p', null), 'me', { now }).kind).toBe('unlocked_by_partner');
});
