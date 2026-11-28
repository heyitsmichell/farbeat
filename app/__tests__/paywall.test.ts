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

import { mapPackages as _mp, withTrialEligibility, trialEligible, DEFAULT_FREE as _DF } from '../src/lib/proLogic';
describe('trial eligibility (QA-E18)', () => {
  const base: any = { pro: false, source: null, payer_id: null, is_payer: false, period_type: null, renews_at: null, expires_at: null, trial_ends_at: null, gift: null, free: _DF, celebrate_partner_unlock: false };
  const offers = _mp([]);
  test('never subscribed: trial shown', () => {
    expect(trialEligible(base)).toBe(true);
    expect(withTrialEligibility(offers, base).annual.hasTrial).toBe(true);
  });
  test('lapsed: no trial wording', () => {
    const lapsed = { ...base, period_type: 'normal', expires_at: '2026-10-01T00:00:00Z' };
    expect(withTrialEligibility(offers, lapsed).annual.hasTrial).toBe(false);
  });
});
