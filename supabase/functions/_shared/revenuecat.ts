export interface EntitlementState {
  isActive: boolean;
  expiresAt: string | null;
  productId: string | null;
  store: string | null;
  periodType: string | null;
  inGrace: boolean;
  /** period_type 'trial': the instant the trial converts to paid (= entitlement expiry), else null */
  trialEndsAt: string | null;
  /** false once the user cancelled auto-renew or a billing issue was detected */
  willRenew: boolean;
  /** true for a non-expiring entitlement (couple_pro_lifetime) */
  lifetime: boolean;
}

export const GIFT_PRODUCT_ID = "couple_pro_gift_year";

export interface GiftPurchase { transactionId: string; purchasedAt: string }

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

// deno-lint-ignore no-explicit-any
const isTest = (p: any) => p?.is_sandbox === true;

/** Purchases of one product that count. A missing is_sandbox flag means a real purchase. */
// deno-lint-ignore no-explicit-any
function counted(sub: any, productId: string, allowSandbox: boolean) {
  const s = sub.subscriptions?.[productId];
  const once = Array.isArray(sub.non_subscriptions?.[productId]) ? sub.non_subscriptions[productId] : [];
  const realSub = s && (allowSandbox || !isTest(s)) ? s : undefined;
  // deno-lint-ignore no-explicit-any
  const realOnce = once.filter((p: any) => allowSandbox || !isTest(p));
  const onlyTest = !realSub && !realOnce.length && (!!s || once.length > 0);
  return { s: realSub, once: realOnce, onlyTest };
}

/**
 * The entitlement names one product. When that one is a test purchase, look for a real, still running
 * purchase of another Pro product (ids start with the entitlement id), so it is not hidden.
 */
// deno-lint-ignore no-explicit-any
function realPurchase(sub: any, entitlementId: string, now: number): { productId: string; expires: string | null } | null {
  const ids = [...Object.keys(sub.non_subscriptions ?? {}), ...Object.keys(sub.subscriptions ?? {})]
    .filter((id) => id !== GIFT_PRODUCT_ID && id.startsWith(`${entitlementId}_`));
  let best: { productId: string; expires: string | null } | null = null;
  for (const id of ids) {
    const { s, once } = counted(sub, id, false);
    if (once.length && !sub.subscriptions?.[id]) return { productId: id, expires: null }; // lifetime
    const exp = s?.expires_date;
    const until = Math.max(Date.parse(exp ?? "") || 0, Date.parse(s?.grace_period_expires_date ?? "") || 0);
    if (until > now && (!best || Date.parse(exp) > Date.parse(best.expires!))) best = { productId: id, expires: exp };
  }
  return best;
}

export function computeEntitlement(
  // deno-lint-ignore no-explicit-any
  body: any,
  entitlementId: string,
  now: number,
  allowSandbox = false,
): EntitlementState {
  const sub = body?.subscriber ?? {};
  const ent = sub.entitlements?.[entitlementId];
  const none: EntitlementState = { isActive: false, expiresAt: null, productId: null, store: null, periodType: null, inGrace: false, trialEndsAt: null, willRenew: false, lifetime: false };
  if (!ent) return none;
  let productId: string | null = ent.product_identifier ?? null;
  // The gift product is applied by svc_apply_gift (opens_at window), never as a plain entitlement.
  if (productId === GIFT_PRODUCT_ID) return none;
  let exp: string | null = ent.expires_date ?? null;
  let bought = counted(sub, productId ?? "", allowSandbox);
  if (bought.onlyTest) {
    const real = realPurchase(sub, entitlementId, now);
    if (!real) return none;
    ({ productId, expires: exp } = real);
    bought = counted(sub, productId, allowSandbox);
  }
  const s = bought.s;
  const graceStr: string | null = s?.grace_period_expires_date ?? null;
  const graceMs = graceStr ? Date.parse(graceStr) : NaN;
  const expActive = exp === null || Date.parse(exp) > now;
  const graceActive = !Number.isNaN(graceMs) && graceMs > now;
  const isActive = expActive || graceActive;
  const periodType: string | null = s?.period_type ?? null;
  const lifetime = exp === null && isActive;
  return {
    isActive,
    expiresAt: graceActive && !expActive ? graceStr : exp,
    productId,
    store: s?.store ?? bought.once[0]?.store ?? null,
    periodType,
    inGrace: graceActive && !expActive,
    trialEndsAt: periodType === "trial" && isActive && exp ? exp : null,
    willRenew: !lifetime && !s?.unsubscribe_detected_at && !s?.billing_issues_detected_at,
    lifetime,
  };
}

/** Purchases of the one-year gift product listed in a subscriber payload (non_subscriptions). */
// deno-lint-ignore no-explicit-any
export function giftPurchases(body: any, allowSandbox = false): GiftPurchase[] {
  const list = body?.subscriber?.non_subscriptions?.[GIFT_PRODUCT_ID];
  if (!Array.isArray(list)) return [];
  const out: GiftPurchase[] = [];
  for (const p of list) {
    if (!allowSandbox && isTest(p)) continue;
    const id = p?.store_transaction_id ?? p?.id;
    const at = p?.purchase_date;
    if (typeof id === "string" && id && typeof at === "string" && !Number.isNaN(Date.parse(at))) {
      out.push({ transactionId: id, purchasedAt: at });
    }
  }
  return out;
}

export async function fetchSubscriber(
  userId: string,
  opts: { apiKey: string; fetch?: FetchFn },
  // deno-lint-ignore no-explicit-any
): Promise<any> {
  const f = opts.fetch ?? fetch;
  const res = await f(`https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(userId)}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${opts.apiKey}`, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`revenuecat_http_${res.status}`);
  return await res.json();
}

export async function fetchEntitlement(
  userId: string,
  opts: { apiKey: string; entitlementId?: string; fetch?: FetchFn; now?: () => number; allowSandbox?: boolean },
): Promise<EntitlementState> {
  return computeEntitlement(await fetchSubscriber(userId, opts), opts.entitlementId ?? "couple_pro", (opts.now ?? Date.now)(), opts.allowSandbox);
}

export async function deleteSubscriber(userId: string, apiKey: string, f: FetchFn = fetch): Promise<void> {
  const res = await f(`https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(userId)}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(10_000),
  });
  await res.body?.cancel();
  if (!res.ok && res.status !== 404) throw new Error(`revenuecat_delete_${res.status}`);
}
