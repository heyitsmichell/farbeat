jest.mock('../src/lib/supabase', () => require('./helpers/emptySupabase'));

import { billedLine, canUse, ctaText, fallbackStatus, finePrint, freeTouchesHint, giftOpensAt, mapPackages, monthlyEquivalent, parseProStatus, planOfPackage, planRow, pickPlan, proRequiredFeature, statusCard, trialLabel, trialTimeline, type PackageLike, withTrialEligibility, trialEligible, DEFAULT_FREE as _DF, FEATURE_COPY, paywallView, graceNotice, trialEndsSoon, trialSoonCopy, giftForMe, shouldCelebrateGift, giftScheduledCopy, noticeSnoozed, storeLabel } from '../src/lib/proLogic';
import { isProRequired, friendlyError } from '../src/lib/errors';
import { EVENTS, keysFor } from '../src/sync/realtime';
import { shouldShowPaywall, type CoupleBilling } from '../src/lib/paywallState';
import { inviteUrl, TERMS_URL, SITE_URL } from '../src/lib/links';

/** The store offers the yearly plan with a free week. */
const trialOffers = () => mapPackages([{ identifier: '$rc', product: { identifier: 'couple_pro_annual', priceString: '$29.99', price: 29.99, introPrice: { price: 0 } } }]);
/** All three plans, the yearly one with the free week. */
const storeOffers = () => mapPackages([
  { product: { identifier: 'couple_pro_annual', priceString: '$29.99', price: 29.99, introPrice: { price: 0 } } },
  { product: { identifier: 'couple_pro_monthly', priceString: '$4.99', price: 4.99 } },
  { product: { identifier: 'couple_pro_lifetime', priceString: '$59.99', price: 59.99 } },
]);

{ // pro
const pkg = (id: string, priceString: string, price: number, intro?: number): PackageLike => ({ identifier: '$rc', product: { identifier: id, priceString, price, introPrice: intro == null ? null : { price: intro } } });

test('maps store packages to plans, leaving out what the store gave no price for', () => {
  expect(planOfPackage(pkg('couple_pro_annual', '$1', 1))).toBe('annual');
  expect(planOfPackage(pkg('couple_pro:annual-base', '$1', 1))).toBe('annual');
  expect(planOfPackage(pkg('couple_pro_lifetime', '$1', 1))).toBe('lifetime');
  expect(planOfPackage(pkg('something_else', '$1', 1))).toBeNull();
  const o = mapPackages([pkg('couple_pro_annual', '€27,99', 27.99, 0), pkg('couple_pro_monthly', '€4,49', 4.49), pkg('couple_pro_lifetime', '', 59.99)]);
  expect(o.annual).toMatchObject({ priceString: '€27,99', hasTrial: true });
  expect(Object.keys(o)).toEqual(['annual', 'monthly']);
  expect(mapPackages([pkg('couple_pro_annual', '$29.99', 29.99, 2.99)]).annual?.hasTrial).toBe(false);
  // No trial from the store, or a person who used theirs: never "7 days free".
  expect(mapPackages([pkg('couple_pro_annual', '$29.99', 29.99)]).annual?.hasTrial).toBe(false);
  expect(mapPackages([pkg('couple_pro_annual', '$29.99', 29.99, 0)], false).annual?.hasTrial).toBe(false);
  expect(mapPackages([])).toEqual({});
});

test('the picked plan falls back to the first one with a price', () => {
  const o = mapPackages([pkg('couple_pro_lifetime', '$59.99', 59.99), pkg('couple_pro_monthly', '$4.99', 4.99)]);
  expect(pickPlan(o, 'annual')).toBe('monthly');
  expect(pickPlan(o, 'lifetime')).toBe('lifetime');
  expect(pickPlan({}, 'annual')).toBeNull();
});

test('monthly equivalent comes from the store number only', () => {
  const o = storeOffers().annual!;
  expect(monthlyEquivalent(o)).toBe('$2.50');
  expect(monthlyEquivalent({ ...o, priceString: '€27,99', price: 27.99 })).toBe('€2,33');
  expect(monthlyEquivalent({ ...o, price: null })).toBeNull();
  expect(planRow({ ...o, price: null }).sub).toBe('7 days free');
  expect(planRow({ ...o, price: null, hasTrial: false }).sub).toBe('');
});

test('plan rows, CTA text and billed price per plan', () => {
  const o = storeOffers();
  const [annual, monthly, lifetime] = [o.annual!, o.monthly!, o.lifetime!];
  expect(planRow(annual)).toMatchObject({ name: 'Yearly', price: '$29.99/yr', badge: true });
  expect(planRow(annual).sub).toBe('7 days free · $2.50 a month for both');
  expect(planRow(monthly)).toMatchObject({ price: '$4.99/mo', badge: false });
  expect(planRow(lifetime).price).toBe('$59.99');
  expect(ctaText(annual)).toBe('Start 7 days free');
  expect(ctaText(monthly)).toBe('Continue for $4.99 a month');
  expect(ctaText(lifetime)).toBe('Get lifetime for $59.99');
  expect(billedLine(annual)).toBe('$29.99 a year, after 7 free days');
  expect(billedLine(lifetime)).toContain('no renewal');
  expect(finePrint(annual)).toContain('$29.99 a year');
  expect(finePrint(monthly)).toContain('renews automatically each month');
  expect(ctaText({ ...annual, hasTrial: false })).toBe('Continue for $29.99 a year');
  expect(trialTimeline({ ...annual, priceString: '€27,99' }).map((t) => `${t.when}: ${t.what}`)).toEqual(['Today: full access', 'Day 5: we remind you', 'Day 7: €27,99 for the year']);
});

const free = parseProStatus({ pro: false, source: 'none', free: { voice_first_used: false, custom_touches_used: 1, custom_touches_limit: 2, ritual_free_kinds: ['tea'], mission_swaps_pro_only: true } });

test('parses the get_pro_status contract tolerantly', () => {
  expect(parseProStatus(null).pro).toBe(false);
  expect(parseProStatus(null).free).toMatchObject({ custom_touches_limit: 2, ritual_free_kinds: ['tea'] });
  const s = parseProStatus([{ pro: true, source: 'gift', payer_id: 'p', is_payer: false, period_type: 'trial', trial_ends_at: '2026-12-04T10:00:00Z', gift: { from_id: 'p', note: 'hi', opens_at: 'a', until: 'b' }, celebrate_partner_unlock: true }]);
  expect(s).toMatchObject({ pro: true, source: 'gift', period_type: 'trial', celebrate_partner_unlock: true });
  expect(s.gift?.note).toBe('hi');
  expect(fallbackStatus(true).pro).toBe(true);
});

test('gate decisions come from status.free', () => {
  expect(canUse('voice', free)).toBe(true);
  expect(canUse('voice', { ...free, free: { ...free.free, voice_first_used: true } })).toBe(false);
  expect(canUse('ritual', free, { ritualKind: 'tea' })).toBe(true);
  expect(canUse('ritual', free, { ritualKind: 'cook' })).toBe(false);
  expect(canUse('touch', free)).toBe(true);
  expect(canUse('touch', { ...free, free: { ...free.free, custom_touches_used: 2 } })).toBe(false);
  expect(canUse('guess_custom', free)).toBe(false);
  expect(canUse('mission_swap', free)).toBe(false);
  expect(canUse('doodle_widget', free)).toBe(false);
  expect(canUse('letters', free)).toBe(false);
  expect(canUse('hold_hands', { ...free, pro: true })).toBe(true);
  expect(canUse('guess_custom', null)).toBe(true); // unknown status never blocks; server decides
  expect(freeTouchesHint(free)).toBe('1 of 2 free touches');
  expect(freeTouchesHint({ ...free, pro: true })).toBeNull();
});

test('PRO_REQUIRED maps to a feature key', () => {
  expect(proRequiredFeature({ code: 'P0001', message: 'PRO_REQUIRED', details: 'voice' })).toBe('voice');
  expect(proRequiredFeature({ message: 'PRO_REQUIRED: ritual' })).toBe('ritual');
  expect(proRequiredFeature({ message: 'PRO_REQUIRED custom_touches' })).toBe('generic');
  expect(proRequiredFeature({ message: 'PRO_REQUIRED guess_custom' })).toBe('guess_custom');
  expect(proRequiredFeature({ message: 'PRO_REQUIRED', hint: 'swap_mission' })).toBe('generic');
  expect(proRequiredFeature({ message: 'PRO_REQUIRED' })).toBe('generic');
  expect(proRequiredFeature({ message: 'RATE_LIMITED' })).toBeNull();
  expect(proRequiredFeature(null)).toBeNull();
  expect(isProRequired({ message: 'PRO_REQUIRED voice' })).toBe('voice');
  expect(friendlyError({ message: 'PRO_REQUIRED voice' })).toContain('Farbeat Pro');
});

test('trial label and status card copy', () => {
  const now = new Date('2026-11-27T12:00:00');
  const trial = parseProStatus({ pro: true, source: 'subscription', period_type: 'trial', is_payer: true, trial_ends_at: '2026-12-04T12:00:00' });
  expect(trialLabel(trial, now)).toBe('Farbeat Pro trial · ends Fri');
  expect(trialLabel({ ...trial, trial_ends_at: '2026-11-26T12:00:00' }, now)).toBeNull();
  expect(trialLabel({ ...trial, period_type: 'normal' }, now)).toBeNull();
  expect(trialLabel(free, now)).toBeNull();
  expect(statusCard(trial, 'Mika', null).line).toContain('Free trial');
  const sub = parseProStatus({ pro: true, source: 'subscription', period_type: 'normal', is_payer: true, renews_at: '2027-11-27T00:00:00' });
  expect(statusCard(sub, 'Mika', 'annual').line).toContain('You pay · Yearly · renews');
  expect(statusCard(sub, 'Mika', 'annual', '$29.99').line).toMatch(/renews .+ · \$29\.99\. Mika never sees the bill\./);
  expect(statusCard(sub, 'Mika', 'annual', null).line).not.toContain('$');
  expect(statusCard({ ...sub, is_payer: false }, 'Sam', null).line).toContain('Sam pays');
  expect(statusCard({ ...sub, source: 'lifetime' }, 'Mika', null).line).toContain('Lifetime');
  expect(statusCard(free, 'Mika', null).headline).toBe('You’re on Farbeat free');
});

test('gift opens-at', () => {
  const now = new Date('2026-11-27T00:00:00Z');
  expect(giftOpensAt('now', now, null)).toEqual(now);
  expect(giftOpensAt('week', now, null)?.toISOString()).toBe('2026-12-04T00:00:00.000Z');
  expect(giftOpensAt('visit', now, null)).toBeNull();
  expect(giftOpensAt('visit', now, '2027-01-10T00:00:00Z')?.toISOString()).toBe('2027-01-10T00:00:00.000Z');
});

test('pro_changed broadcast is registered and invalidates status + couple', () => {
  expect(EVENTS).toContain('pro_changed');
  const keys = keysFor('pro_changed', 'c1');
  expect(keys).toContainEqual(['pro-status', 'c1']);
  expect(keys).toContainEqual(['couple', 'c1']);
});
}

{ // paywall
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

describe('trial eligibility (QA-E18)', () => {
  const base: any = { pro: false, source: null, payer_id: null, is_payer: false, period_type: null, renews_at: null, expires_at: null, trial_ends_at: null, gift: null, free: _DF, celebrate_partner_unlock: false };
  const offers = trialOffers();
  test('never subscribed: trial shown', () => {
    expect(trialEligible(base)).toBe(true);
    expect(withTrialEligibility(offers, base).annual?.hasTrial).toBe(true);
  });
  test('lapsed: no trial wording', () => {
    const lapsed = { ...base, period_type: 'normal', expires_at: '2026-10-01T00:00:00Z' };
    expect(withTrialEligibility(offers, lapsed).annual?.hasTrial).toBe(false);
  });
  test('no yearly plan: nothing to take away', () => {
    expect(withTrialEligibility({}, { ...base, period_type: 'normal' })).toEqual({});
  });
  test('lapsed after the couple row was cleared: last_expired_at alone blocks the trial (R15-38)', () => {
    expect(trialEligible({ ...base, last_expired_at: '2026-12-01T00:00:00Z' })).toBe(false);
  });
});
}

describe('store copy and routing', () => {
  const o = storeOffers();
  test('annual fine print states auto-renew', () => {
    expect(finePrint(o.annual!)).toBe('Free for 7 days, then $29.99 a year. Renews automatically each year until you cancel, at least 24 hours before it renews, in your store settings. We remind you on day 5.');
    expect(finePrint(o.monthly!)).toBe('$4.99 a month, renews automatically each month until you cancel in your store settings.');
  });
  test('exact feature keys only', () => {
    for (const k of ['voice', 'ritual', 'touch', 'guess_custom', 'mission_swap', 'visit_plan']) expect(proRequiredFeature({ message: 'PRO_REQUIRED', detail: k, hint: k })).toBe(k);
    expect(proRequiredFeature({ message: 'PRO_REQUIRED', hint: 'update' })).toBe('generic');
    expect(proRequiredFeature({ message: 'PRO_REQUIRED', hint: 'INVALID_DATE' })).toBe('generic');
    expect(proRequiredFeature({ message: 'PRO_REQUIRED', hint: 'custom' })).toBe('generic');
    expect(proRequiredFeature({ message: 'PRO_REQUIRED', hint: 'call' })).toBe('generic');
    expect(Object.keys(FEATURE_COPY)).not.toContain('call_decks');
  });
  test('links', () => {
    expect(inviteUrl('ABC234')).toBe(`${SITE_URL}/i/ABC234`);
    expect(TERMS_URL).toBe(`${SITE_URL}/terms`);
  });
});

describe('paywall decision', () => {
  const st = (o: Record<string, unknown>) => parseProStatus({ pro: true, ...o });
  test('not pro shows the plans', () => {
    expect(paywallView(parseProStatus({ pro: false }), 'me')).toEqual({ kind: 'plans' });
    expect(paywallView(null, 'me')).toEqual({ kind: 'plans' });
  });
  test('pro through the partner shows the covered card', () => {
    expect(paywallView(st({ source: 'subscription', payer_id: 'p', is_payer: false }), 'me')).toEqual({ kind: 'covered', by: 'partner' });
  });
  test('pro through me shows the already-have state', () => {
    expect(paywallView(st({ source: 'subscription', payer_id: 'me', is_payer: true }), 'me')).toEqual({ kind: 'mine' });
  });
  test('a gift shows the covered card, never the plans', () => {
    const gift = { from_id: 'g', note: null, opens_at: 'x', until: 'y' };
    expect(paywallView(st({ source: 'gift', payer_id: 'g', is_payer: false, gift }), 'me')).toEqual({ kind: 'covered', by: 'other' });
    expect(paywallView(st({ source: 'gift', payer_id: 'me', is_payer: true, gift: { ...gift, from_id: 'me' } }), 'me')).toEqual({ kind: 'covered', by: 'me' });
  });
});

describe('billing states', () => {
  const st = (o: Record<string, unknown>) => parseProStatus({ pro: true, source: 'subscription', ...o });
  const now = new Date('2026-11-30T12:00:00Z');
  const inDays = (d: number) => new Date(now.getTime() + d * 86_400_000).toISOString();
  test('grace card shows for the payer only', () => {
    expect(graceNotice(st({ is_payer: true, in_grace: true, grace_until: inDays(4) }))).toEqual({ until: inDays(4) });
    expect(graceNotice(st({ is_payer: false, in_grace: true }))).toBeNull();
    expect(graceNotice(st({ is_payer: true, in_grace: false }))).toBeNull();
  });
  test('snooze lasts 24 hours and store label follows the store', () => {
    expect(noticeSnoozed(now.getTime() - 3_600_000, now.getTime())).toBe(true);
    expect(noticeSnoozed(now.getTime() - 25 * 3_600_000, now.getTime())).toBe(false);
    expect(storeLabel('play_store', true)).toBe('Google Play');
    expect(storeLabel('app_store', false)).toBe('the App Store');
  });
  test('trial-soon window is two days', () => {
    expect(trialEndsSoon(st({ period_type: 'trial', trial_ends_at: inDays(1.5) }), now)).not.toBeNull();
    expect(trialEndsSoon(st({ period_type: 'trial', trial_ends_at: inDays(4) }), now)).toBeNull();
    expect(trialEndsSoon(st({ period_type: 'trial', trial_ends_at: inDays(-1) }), now)).toBeNull();
    expect(trialEndsSoon(st({ period_type: 'normal', trial_ends_at: inDays(1) }), now)).toBeNull();
  });
  test('trial copy differs for payer and partner', () => {
    const soon = { period_type: 'trial', trial_ends_at: new Date(Date.now() + 86_400_000).toISOString(), will_renew: true };
    expect(trialSoonCopy(st({ ...soon, is_payer: true }), 'Sam', '€27,99')?.headline).toContain('€27,99 a year for both of you');
    expect(trialSoonCopy(st({ ...soon, is_payer: true }), 'Sam')?.headline).toMatch(/^Trial ends [^$]+\.$/);
    const partner = trialSoonCopy(st({ ...soon, is_payer: false }), 'Sam');
    expect(partner?.headline).toContain("Sam’s trial covers you both until");
    expect(partner?.manage).toBe(false);
  });
  test('gift celebration fires once, only for the recipient', () => {
    const gift = { from_id: 'g', from_name: 'Sam', note: 'for us', opens_at: inDays(-1), until: inDays(364), opened: true };
    const s = st({ gift });
    expect(giftForMe(s, 'me')).toBe('arrived');
    expect(giftForMe(s, 'g')).toBeNull();
    expect(shouldCelebrateGift(s, 'me', false)).toBe(true);
    expect(shouldCelebrateGift(s, 'me', true)).toBe(false);
  });
  test('the buyer sees a scheduled-gift card; the recipient gets nothing', () => {
    const gift = { from_id: 'g', from_name: 'Sam', note: 'for us', opens_at: inDays(3), until: inDays(368), opened: false };
    const s = st({ gift });
    expect(giftScheduledCopy(s, 'g', 'Alex')?.headline).toMatch(/^Your gift to Alex opens on /);
    expect(giftScheduledCopy(s, 'me', 'Sam')).toBeNull();
    expect(shouldCelebrateGift(s, 'me', false)).toBe(false);
    expect(giftScheduledCopy(st({ gift: { ...gift, opened: true } }), 'g', 'Alex')).toBeNull();
  });
});

describe('lapsedProDate', () => {
  const { parseProStatus, lapsedProDate } = require('../src/lib/proLogic');
  it('shows the end date only when Pro is off and the server sent one', () => {
    expect(lapsedProDate(parseProStatus({ pro: false, last_expired_at: '2026-10-05T10:00:00Z' }))).toMatch(/2026/);
    expect(lapsedProDate(parseProStatus({ pro: true, last_expired_at: '2026-10-05T10:00:00Z' }))).toBeNull();
    expect(lapsedProDate(parseProStatus({ pro: false }))).toBeNull();
  });
});

test('partner celebration lists four things, without bullets, with curly apostrophes', () => {
  const { readFileSync } = require('fs') as typeof import('fs');
  const { join } = require('path') as typeof import('path');
  const src = readFileSync(join(__dirname, '../app/pro-unlocked.tsx'), 'utf8');
  expect(src).toContain('Plan your next visit, day by day');
  expect(src).toContain('It’s already on.');
  expect(src).not.toContain('· ${');
});
