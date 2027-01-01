// Farbeat Pro pure logic (plan mapping, price formatting, CTA/fine print, gate decisions, trial label). No native imports: unit-testable.
// Contract: docs/SUBSCRIPTION-PLAN-2026-11-27.md "Build contract".
import type { TKey } from '../i18n/types';

export type PlanId = 'annual' | 'monthly' | 'lifetime';
export type FeatureKey =
  | 'voice' | 'ritual' | 'touch' | 'guess_custom' | 'mission_swap' | 'doodle_widget'
  | 'letters' | 'memories' | 'vault' | 'hold_hands'
  | 'song' | 'draw_live' | 'focus_length' | 'focus_stats' | 'year_songs' | 'game_remember' | 'forfeit_custom' | 'game_twenty' | 'game_hunt' | 'game_story'
  | 'listen_hearts' | 'listen_save' | 'listen_history' | 'listen_date'
  | 'visit_plan'
  | 'mochi_wear'
  | 'generic';

export type ProSource = 'subscription' | 'lifetime' | 'gift' | 'none';
export type ProStatus = {
  pro: boolean;
  source: ProSource;
  payer_id: string | null;
  is_payer: boolean;
  period_type: 'trial' | 'normal' | null;
  renews_at: string | null;
  expires_at: string | null;
  /** When a past subscription or gift ended (server: get_pro_status.last_expired_at; absent until that is deployed). */
  last_expired_at?: string | null;
  trial_ends_at: string | null;
  gift: { from_id: string; from_name: string | null; note: string | null; opens_at: string; until: string; opened: boolean } | null;
  in_grace: boolean;
  grace_until: string | null;
  will_renew: boolean;
  store: string | null;
  free: { voice_first_used: boolean; custom_touches_used: number; custom_touches_limit: number; ritual_free_kinds: string[]; mission_swaps_pro_only: boolean };
  celebrate_partner_unlock: boolean;
};

export const DEFAULT_FREE: ProStatus['free'] = { voice_first_used: false, custom_touches_used: 0, custom_touches_limit: 2, ritual_free_kinds: ['tea'], mission_swaps_pro_only: true };

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

/** Tolerant parse of the get_pro_status jsonb (RPC may return the object or a one-row array). */
export function parseProStatus(raw: unknown): ProStatus {
  const r = obj(Array.isArray(raw) ? raw[0] : raw);
  const f = obj(r.free);
  const g = obj(r.gift);
  const src = r.source === 'subscription' || r.source === 'lifetime' || r.source === 'gift' ? r.source : 'none';
  const kinds = Array.isArray(f.ritual_free_kinds) ? (f.ritual_free_kinds.filter((k) => typeof k === 'string') as string[]) : DEFAULT_FREE.ritual_free_kinds;
  return {
    pro: r.pro === true,
    source: src,
    payer_id: str(r.payer_id),
    is_payer: r.is_payer === true,
    period_type: r.period_type === 'trial' || r.period_type === 'normal' ? r.period_type : null,
    renews_at: str(r.renews_at),
    expires_at: str(r.expires_at),
    last_expired_at: str(r.last_expired_at),
    trial_ends_at: str(r.trial_ends_at),
    gift: str(g.from_id) ? { from_id: g.from_id as string, from_name: str(g.from_name), note: str(g.note), opens_at: str(g.opens_at) ?? '', until: str(g.until) ?? '', opened: g.opened === undefined ? !(Date.parse(str(g.opens_at) ?? '') > Date.now()) : g.opened === true } : null,
    in_grace: r.in_grace === true,
    grace_until: str(r.grace_until),
    will_renew: r.will_renew === true,
    store: str(r.store),
    free: {
      voice_first_used: f.voice_first_used === true,
      custom_touches_used: typeof f.custom_touches_used === 'number' ? f.custom_touches_used : 0,
      custom_touches_limit: typeof f.custom_touches_limit === 'number' ? f.custom_touches_limit : DEFAULT_FREE.custom_touches_limit,
      ritual_free_kinds: kinds,
      mission_swaps_pro_only: f.mission_swaps_pro_only !== false,
    },
    celebrate_partner_unlock: r.celebrate_partner_unlock === true,
  };
}

/** Status synthesised from the couple row when the RPC is unavailable (older backend). */
export function fallbackStatus(pro: boolean): ProStatus {
  return parseProStatus({ pro, source: pro ? 'subscription' : 'none' });
}

// ---- plans and prices
export const TRIAL_DAYS = 7;

/** A plan the store gave a price for. Prices only ever come from the store. */
export type PlanOffer = { plan: PlanId; priceString: string; price: number | null; hasTrial: boolean };
export type PlanOffers = Partial<Record<PlanId, PlanOffer>>;

/** Structural subset of a RevenueCat package, so this stays free of native imports. */
export type PackageLike = {
  identifier?: string; packageType?: string;
  product: { identifier?: string; priceString: string; price?: number; introPrice?: { price: number } | null; defaultOption?: { freePhase?: unknown } | null };
};

export function planOfPackage(p: PackageLike): PlanId | null {
  const id = `${p.product.identifier ?? ''} ${p.identifier ?? ''} ${p.packageType ?? ''}`.toLowerCase();
  if (id.includes('lifetime')) return 'lifetime';
  if (id.includes('annual') || id.includes('year')) return 'annual';
  if (id.includes('month')) return 'monthly';
  return null;
}

/**
 * Map store packages onto the three plans; a plan the store sent no price for is left out.
 * A free trial is shown only when the store itself offers one (Apple 3.1.2), and never when `trialAllowed` is false.
 */
export function mapPackages(pkgs: PackageLike[], trialAllowed = true): PlanOffers {
  const out: PlanOffers = {};
  for (const p of pkgs) {
    const plan = planOfPackage(p);
    if (!plan || out[plan] || !p.product.priceString) continue;
    out[plan] = {
      plan, priceString: p.product.priceString, price: typeof p.product.price === 'number' ? p.product.price : null,
      hasTrial: plan === 'annual' && trialAllowed && (p.product.introPrice?.price === 0 || !!p.product.defaultOption?.freePhase),
    };
  }
  return out;
}

/** "$2.50" from "$29.99" / 29.99, keeping the store's currency symbol and decimal mark. Null without the store's number. */
export function monthlyEquivalent(o: PlanOffer): string | null {
  if (o.price == null) return null;
  const n = (o.price / 12).toFixed(2);
  const comma = o.priceString.includes(',') && !o.priceString.includes('.');
  return o.priceString.replace(/\d[\d.,]*/, comma ? n.replace('.', ',') : n);
}

export const PLAN_ORDER: PlanId[] = ['annual', 'monthly', 'lifetime'];
export const PLAN_NAMES: Record<PlanId, string> = { annual: 'Yearly', monthly: 'Monthly', lifetime: 'Lifetime' };

/** The picked plan, or the first one that has a price when it has none. */
export function pickPlan(offers: PlanOffers, picked: PlanId): PlanId | null {
  return offers[picked] ? picked : PLAN_ORDER.find((id) => offers[id]) ?? null;
}

// ---- what the store has told us so far
export type StoreState = 'loading' | 'ready' | 'missing';
/** Earlier store prices win over a failed refresh; a retry without any is loading again. */
export function storeState(hasData: boolean, fetching: boolean, failed: boolean): StoreState {
  if (hasData) return 'ready';
  return failed && !fetching ? 'missing' : 'loading';
}

export function planRow(o: PlanOffer): { id: PlanId; name: string; sub: string; price: string; badge: boolean } {
  const name = PLAN_NAMES[o.plan];
  if (o.plan === 'annual') {
    const eq = monthlyEquivalent(o);
    const sub = [o.hasTrial ? `${TRIAL_DAYS} days free` : null, eq ? `${eq} a month for both` : null].filter(Boolean).join(' · ');
    return { id: 'annual', name, sub, price: `${o.priceString}/yr`, badge: true };
  }
  if (o.plan === 'monthly') return { id: 'monthly', name, sub: 'No trial · cancel anytime', price: `${o.priceString}/mo`, badge: false };
  return { id: 'lifetime', name, sub: 'Pay once, both of you, forever', price: o.priceString, badge: false };
}

export function ctaText(o: PlanOffer): string {
  if (o.plan === 'annual') return o.hasTrial ? `Start ${TRIAL_DAYS} days free` : `Continue for ${o.priceString} a year`;
  if (o.plan === 'monthly') return `Continue for ${o.priceString} a month`;
  return `Get lifetime for ${o.priceString}`;
}

/** The billed price, stated plainly and prominently above the button. */
export function billedLine(o: PlanOffer): string {
  if (o.plan === 'annual') return o.hasTrial ? `${o.priceString} a year, after ${TRIAL_DAYS} free days` : `${o.priceString} a year`;
  if (o.plan === 'monthly') return `${o.priceString} a month`;
  return `${o.priceString} once, no renewal`;
}

export function finePrint(o: PlanOffer): string {
  if (o.plan === 'annual') return o.hasTrial
    ? `Free for ${TRIAL_DAYS} days, then ${o.priceString} a year. Renews automatically each year until you cancel, at least 24 hours before it renews, in your store settings. We remind you on day 5.`
    : `${o.priceString} a year. Renews automatically each year until you cancel, at least 24 hours before it renews, in your store settings.`;
  if (o.plan === 'monthly') return `${o.priceString} a month, renews automatically each month until you cancel in your store settings.`;
  return `One payment of ${o.priceString}. It never renews and covers you both.`;
}

export function trialTimeline(annual: PlanOffer): { when: string; what: string }[] {
  return [
    { when: 'Today', what: 'full access' },
    { when: 'Day 5', what: 'we remind you' },
    { when: `Day ${TRIAL_DAYS}`, what: `${annual.priceString} for the year` },
  ];
}

// ---- gate decisions (from status.free)
export type GateCtx = { ritualKind?: string };

/** May the user do this now without Farbeat Pro? Unknown status never blocks: the server is the gate and PRO_REQUIRED is handled. */
export function canUse(feature: FeatureKey, status: ProStatus | null | undefined, ctx: GateCtx = {}): boolean {
  if (!status || status.pro) return true;
  const f = status.free;
  switch (feature) {
    case 'voice': return !f.voice_first_used;
    case 'ritual': return !ctx.ritualKind || f.ritual_free_kinds.includes(ctx.ritualKind);
    case 'touch': return f.custom_touches_used < f.custom_touches_limit;
    case 'mission_swap': return !f.mission_swaps_pro_only;
    case 'song': case 'draw_live': case 'listen_date': return true; // free allowances are counted by the server
    default: return false; // guess_custom, doodle_widget, letters, memories, vault, hold_hands, year_songs
  }
}

export function freeTouchesHint(status: ProStatus | null | undefined): string | null {
  if (!status || status.pro) return null;
  const used = Math.min(status.free.custom_touches_used, status.free.custom_touches_limit);
  return `${used} of ${status.free.custom_touches_limit} free touches`;
}

/** Exact feature keys only (the server sends p_feature as detail/hint, see private.require_pro). No fuzzy matching. */
const FEATURE_KEYS: FeatureKey[] = ['voice', 'ritual', 'touch', 'guess_custom', 'mission_swap', 'doodle_widget', 'letters', 'memories', 'vault', 'hold_hands', 'song', 'draw_live', 'focus_length', 'focus_stats', 'year_songs', 'game_remember', 'forfeit_custom', 'game_twenty', 'game_hunt', 'game_story', 'listen_hearts', 'listen_save', 'listen_history', 'listen_date', 'visit_plan', 'mochi_wear'];

/** Feature key for a PRO_REQUIRED error (feature rides in the message detail), or null when it is some other error. */
export function proRequiredFeature(err: unknown): FeatureKey | null {
  const parts: string[] = [];
  if (typeof err === 'string') parts.push(err);
  else if (err && typeof err === 'object') {
    const e = err as { message?: unknown; details?: unknown; hint?: unknown };
    for (const k of [e.message, e.details, e.hint]) if (typeof k === 'string') parts.push(k);
  }
  const text = parts.join(' ');
  const at = text.indexOf('PRO_REQUIRED');
  if (at < 0) return null;
  const rest = text.slice(at + 'PRO_REQUIRED'.length) + ' ' + text.slice(0, at);
  const exact = FEATURE_KEYS.find((k) => new RegExp(`(^|[^a-z_])${k}([^a-z_]|$)`, 'i').test(rest));
  return exact ?? 'generic';
}

// ---- trial and dates
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const shortDate = (iso: string | Date): string => { const d = new Date(iso); return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`; };

/** "Farbeat Pro trial · ends Fri" while in trial and not yet ended; otherwise null. */
export function trialLabel(status: ProStatus | null | undefined, now: Date = new Date()): string | null {
  if (!status?.pro || status.period_type !== 'trial' || !status.trial_ends_at) return null;
  const end = new Date(status.trial_ends_at);
  if (Number.isNaN(end.getTime()) || end.getTime() <= now.getTime()) return null;
  const days = (end.getTime() - now.getTime()) / 86_400_000;
  return days <= 7 ? `Farbeat Pro trial · ends ${DAYS[end.getDay()]}` : `Farbeat Pro trial · ends ${end.getDate()} ${MONTHS[end.getMonth()]}`;
}

export type StatusCard = { headline: string; line: string };
/** Manage screen text from the status. `partner` is the partner's first name. */
export function statusCard(s: ProStatus, partner: string, plan: PlanId | null, price?: string | null): StatusCard {
  if (!s.pro) return { headline: 'You’re on Farbeat free', line: 'Everything that keeps you close stays free for both of you. If you had Pro before, everything you made is still yours.' };
  const who = s.is_payer ? 'You pay' : `${partner} pays`;
  const noBill = s.is_payer ? ` ${partner} never sees the bill.` : ' Nothing to pay on your side.';
  if (s.source === 'lifetime') return { headline: 'On for both of you, for good', line: `${who} · Lifetime · no renewal.${noBill}` };
  if (s.source === 'gift') return { headline: 'On for both of you', line: `A gift${s.expires_at ? ` · until ${shortDate(s.expires_at)}` : ''}. No renewal.` };
  const planName = s.period_type === 'trial' ? 'Free trial' : plan === 'annual' ? 'Yearly' : plan === 'monthly' ? 'Monthly' : 'Subscription';
  const graceUntil = s.is_payer && s.in_grace ? (s.grace_until ?? s.expires_at) : null;
  const when = graceUntil ? ` · Payment pending · on until ${shortDate(graceUntil)}` : s.period_type === 'trial' && s.trial_ends_at ? ` · trial ends ${shortDate(s.trial_ends_at)}` : s.renews_at ? ` · renews ${shortDate(s.renews_at)}` : s.expires_at ? ` · ends ${shortDate(s.expires_at)}` : '';
  const cost = price && !graceUntil && s.period_type !== 'trial' && s.renews_at ? ` · ${price}` : '';
  return { headline: 'On for both of you', line: `${who} · ${planName}${when}${cost}.${noBill}` };
}

/** Pro screen line for a couple whose Pro has lapsed (needs get_pro_status.last_expired_at). */
export function lapsedProDate(s: ProStatus): string | null {
  return !s.pro && s.last_expired_at ? shortDate(s.last_expired_at) : null;
}

// ---- gift timing
export type GiftWhen = 'now' | 'week' | 'month' | 'visit';
export function giftOpensAt(when: GiftWhen, now: Date, visitAt: string | null): Date | null {
  if (when === 'now') return now;
  if (when === 'week') return new Date(now.getTime() + 7 * 86_400_000);
  if (when === 'month') return new Date(now.getTime() + 30 * 86_400_000);
  return visitAt ? new Date(visitAt) : null;
}
export const GIFT_NOTE_MAX = 140;

// ---- feature copy for Pro moment sheets
export type FeatureCopy = { title: (partner: string) => string; lead: string; bullets: string[] };
export const FEATURE_COPY: Record<FeatureKey, FeatureCopy> = {
  voice: { title: (p) => `Wake ${p} with your voice, every morning`, lead: 'Your first one was free', bullets: ['A new voice every night, up to 30 seconds', 'Your doodles on their home screen', 'Letters, more memories, hold hands and every ritual'] },
  ritual: { title: (p) => `Cook, listen or watch the moon with ${p}`, lead: 'Tea together is always free', bullets: ['Cooking, song and moon rituals', 'A new ritual whenever you like'] },
  touch: { title: () => 'Make as many touches as you like', lead: 'Two of your own are free', bullets: ['Up to 12 custom touches', 'Hearts, hugs and heartbeats stay free, always'] },
  guess_custom: { title: (p) => `Write your own question for ${p}`, lead: 'The starter questions are always free', bullets: ['Your own question and answers', 'Ask about anything only they would know'] },
  mission_swap: { title: () => 'Not feeling this one? Swap it', lead: 'Your weekly mission is always free', bullets: ['Swap for a different mission', 'Pick the one that feels right this week'] },
  doodle_widget: { title: (p) => `Put ${p}’s doodles on your home screen`, lead: 'Sending doodles is always free', bullets: ['The doodle widget', 'They see it every time they unlock'] },
  letters: { title: (p) => `Write ${p} a letter for later`, lead: 'Opening letters is always free', bullets: ['Open-when letters', 'Sealed until the moment you pick', 'Kept forever, for two'] },
  memories: { title: () => 'Keep your memories close', lead: 'Everything already saved stays yours', bullets: ['As many photo memories as you like', 'Kept forever, for two'] },
  vault: { title: () => 'Swipe on new dates together', lead: 'Your matches always stay readable', bullets: ['The Date Vault', 'Wishes your person can claim', 'Matches you keep'] },
  song: { title: (p) => `Send ${p} every song that reminds you of them`, lead: 'One song a day is always free', bullets: ['As many songs a day as you like', 'Draw together live, whenever you like', 'Longer sessions in the Study room'] },
  draw_live: { title: (p) => `Draw on one page with ${p}, at the same time`, lead: 'Your first one was free', bullets: ['Draw together live, whenever you like', 'As many songs a day as you like', 'Longer sessions in the Study room'] },
  focus_length: { title: () => 'Focus for as long as you need', lead: '25 minutes is always free', bullets: ['Sessions of 50 or 90 minutes', 'How long you focused together this week', 'Draw together live, whenever you like'] },
  focus_stats: { title: () => 'See your week of focusing together', lead: '25 minutes is always free', bullets: ['How long you focused together this week', 'Sessions of 50 or 90 minutes', 'Draw together live, whenever you like'] },
  year_songs: { title: (p) => `Your year in songs with ${p}`, lead: 'Your monthly recap always counts your songs', bullets: ['Every song you sent each other this year, on one card', 'Your top artist, busiest month and longest streak', 'Part of Farbeat Pro for both of you'] },
  game_remember: { title: () => 'Remember us?', lead: 'A quiz made from your own songs, memories, letters and doodles. Nobody else could play it.', bullets: ['Five questions about when it happened', 'Made from your own shared story'] },
  forfeit_custom: { title: () => 'Custom forfeits', lead: 'Write your own forfeit for the person who lost the ladder.', bullets: ['Make it personal and playful', 'They can skip it any time'] },
  game_twenty: { title: () => '20 questions', lead: 'Pick something for your person to discover, one question at a time.', bullets: ['Ask about a shared memory or anything at all', 'Take turns at your own pace'] },
  game_hunt: { title: () => 'Scavenger hunt', lead: 'Send a little photo challenge for your person to find.', bullets: ['A small moment from wherever they are', 'They choose whether to send a photo'] },
  game_story: { title: () => 'Story chain', lead: 'Write a story together, one sentence each.', bullets: ['Take turns for up to 20 lines', 'Your finished stories stay together'] },
  listen_hearts: { title: () => 'Send little hearts while you listen', lead: 'Listening together is always free.', bullets: ['Float a heart to the song they love', 'Keep the feeling with your shared session'] },
  listen_save: { title: () => 'Save your session to Our soundtrack', lead: 'Listening together is always free.', bullets: ['Keep the songs you played together', 'Your picks and notes stay with each song'] },
  listen_history: { title: () => 'Look back on the songs you shared', lead: 'Your current listening room is always free.', bullets: ['See past sessions together', 'Find each song, note and heart again'] },
  listen_date: { title: (p) => `Make a listening date with ${p}`, lead: 'Your first listening date is on us.', bullets: ['Pick a weekly time that works for you both', 'Get a reminder shortly before'] },
  visit_plan: { title: () => 'Plan the little things too', lead: 'Your countdown, ideas and fund stay free', bullets: ['Day by day plan and packing lists', 'Letters for after goodbye', 'All your past visits'] },
  mochi_wear: { title: () => 'Dress up your Mochis', lead: 'Your color and the scarf stay free', bullets: ['A bow, a flower and a luggage tag', 'One of you pays, both of you can wear them'] },
  hold_hands: { title: (p) => `Hold hands with ${p}, live`, lead: 'Press together, from anywhere', bullets: ['Feel each other through your phones', 'Works across time zones', 'Part of Farbeat Pro for both of you'] },
  generic: { title: () => 'This one is part of Farbeat Pro', lead: 'One subscription, both of you', bullets: ['Voice, rituals, letters and more memories', 'More games, like Remember us? and story chain', 'Saved listening nights, hearts and weekly dates', 'Everything you made stays readable'] },
};

/** QA-E18: the free trial is only for couples who never had Pro. Lapsed couples see the normal subscribe copy. */
export function trialEligible(status: ProStatus | null | undefined): boolean {
  if (!status) return true;
  // R15-38: after a real lapse the couple row is cleared, so only last_expired_at still shows they had Pro.
  return !(status.period_type || status.expires_at || status.trial_ends_at || status.last_expired_at);
}
export function withTrialEligibility(offers: PlanOffers, status: ProStatus | null | undefined): PlanOffers {
  return !offers.annual || trialEligible(status) ? offers : { ...offers, annual: { ...offers.annual, hasTrial: false } };
}

// ---- paywall decision
export type PaywallView =
  | { kind: 'plans' }
  | { kind: 'mine' }                                  // I pay: "You already have Farbeat Pro"
  | { kind: 'covered'; by: 'partner' | 'me' | 'other' }; // someone else (or a gift) already covers us, nothing to buy

/** What the paywall shows. Never offer a second purchase when the couple is already Pro. */
export function paywallView(s: ProStatus | null | undefined, myId?: string | null): PaywallView {
  if (!s || !s.pro) return { kind: 'plans' };
  if (s.source === 'gift') {
    const from = s.gift?.from_id ?? s.payer_id;
    return { kind: 'covered', by: from && myId && from === myId ? 'me' : 'other' }; // the giver may be an ex: never name them
  }
  return s.is_payer ? { kind: 'mine' } : { kind: 'covered', by: 'partner' };
}

// ---- billing states: payment problem, trial ending soon, gifts (recipient side)
const DAY_MS = 86_400_000;
export const NOTICE_SNOOZE_MS = DAY_MS;
export const TRIAL_SOON_DAYS = 2;

/** "the App Store" / "Google Play" from the store the payer bought in (falls back to the platform's store). */
export function storeLabel(store: string | null | undefined, fallbackIos: boolean): string {
  const k = (store ?? '').toLowerCase();
  if (k.includes('play')) return 'Google Play';
  if (k.includes('app_store') || k.includes('appstore') || k.includes('apple') || k === 'mac_app_store') return 'the App Store';
  return fallbackIos ? 'the App Store' : 'Google Play';
}

/** Payment problem: only the payer, only while the store is retrying. The partner sees nothing. */
export function graceNotice(s: ProStatus | null | undefined): { until: string | null } | null {
  if (!s?.pro || !s.is_payer || !s.in_grace) return null;
  return { until: s.grace_until ?? s.expires_at };
}
export const GRACE_WHY = 'Your card or the store account was declined. The store tries again for a few days, and Pro stays on while it does.';

/** Trial ends within TRIAL_SOON_DAYS days. */
export function trialEndsSoon(s: ProStatus | null | undefined, now: Date = new Date()): { endsOn: string; renewsOn: string } | null {
  if (!s?.pro || s.period_type !== 'trial' || !s.trial_ends_at) return null;
  const end = Date.parse(s.trial_ends_at);
  if (Number.isNaN(end) || end <= now.getTime() || end - now.getTime() > TRIAL_SOON_DAYS * DAY_MS) return null;
  return { endsOn: shortDate(s.trial_ends_at), renewsOn: shortDate(s.trial_ends_at) };
}

export type TrialSoonCopy = { headline: string; lines: string[]; manage: boolean };
/** `price`: the store's own yearly price; without it no amount is named. */
export function trialSoonCopy(s: ProStatus, partner: string, price?: string | null): TrialSoonCopy | null {
  const t = trialEndsSoon(s);
  if (!t) return null;
  if (!s.is_payer) return { headline: `${partner}’s trial covers you both until ${t.endsOn}.`, lines: [], manage: false };
  return {
    headline: price ? `Trial ends ${t.endsOn}. Then ${price} a year for both of you.` : `Trial ends ${t.endsOn}.`,
    lines: s.will_renew ? [`Nothing to do. It renews on ${t.renewsOn} unless you cancel.`, 'Cancel anytime in the store.'] : ['Cancel anytime in the store.'],
    manage: true,
  };
}

/** A snoozed notice stays hidden for 24 hours. */
export function noticeSnoozed(at: number | null | undefined, now: number = Date.now()): boolean {
  return typeof at === 'number' && at > 0 && now - at < NOTICE_SNOOZE_MS;
}

/** A gift for me (not one I bought): 'waiting' until it opens, then 'arrived'. */
export function giftForMe(s: ProStatus | null | undefined, myId: string | null | undefined): 'waiting' | 'arrived' | null {
  const g = s?.gift;
  if (!g || !myId || g.from_id === myId) return null;
  return g.opened ? 'arrived' : 'waiting';
}
export const giftSeenKey = (g: { from_id: string; opens_at: string }): string => `gift_seen:${g.from_id}:${g.opens_at}`;
/** Celebrate an opened gift exactly once: `seen` says whether this gift was already celebrated on this device. */
export function shouldCelebrateGift(s: ProStatus | null | undefined, myId: string | null | undefined, seen: boolean): boolean {
  return giftForMe(s, myId) === 'arrived' && !seen;
}
/** The buyer's own scheduled gift (the recipient never sees it before it opens). */
export function giftScheduledCopy(s: ProStatus | null | undefined, myId: string | null | undefined, partner: string): { headline: string; line: string } | null {
  const g = s?.gift;
  if (!g || !myId || g.from_id !== myId || g.opened) return null;
  return { headline: `Your gift to ${partner} opens on ${shortDate(g.opens_at)}.`, line: 'It stays a surprise until then.' };
}

// R16-01: the sign-out sheet only promises that Pro keeps running when the couple has it.
export function signOutBodyKey(pro: boolean): TKey { return pro ? 'settings.signOutSheet.bodyPro' : 'settings.signOutSheet.bodyFree'; }
