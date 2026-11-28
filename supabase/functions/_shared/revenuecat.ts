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

export function computeEntitlement(
  // deno-lint-ignore no-explicit-any
  body: any,
  entitlementId: string,
  now: number,
): EntitlementState {
  const sub = body?.subscriber ?? {};
  const ent = sub.entitlements?.[entitlementId];
  const none: EntitlementState = { isActive: false, expiresAt: null, productId: null, store: null, periodType: null, inGrace: false, trialEndsAt: null, willRenew: false, lifetime: false };
  if (!ent) return none;
  const productId: string | null = ent.product_identifier ?? null;
  // The gift product is applied by svc_apply_gift (opens_at window), never as a plain entitlement.
  if (productId === GIFT_PRODUCT_ID) return none;
  const s = productId ? sub.subscriptions?.[productId] : undefined;
  const exp: string | null = ent.expires_date ?? null;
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
    store: s?.store ?? sub.non_subscriptions?.[productId ?? ""]?.[0]?.store ?? null,
    periodType,
    inGrace: graceActive && !expActive,
    trialEndsAt: periodType === "trial" && isActive && exp ? exp : null,
    willRenew: !lifetime && !s?.unsubscribe_detected_at && !s?.billing_issues_detected_at,
    lifetime,
  };
}

/** Purchases of the one-year gift product listed in a subscriber payload (non_subscriptions). */
// deno-lint-ignore no-explicit-any
export function giftPurchases(body: any): GiftPurchase[] {
  const list = body?.subscriber?.non_subscriptions?.[GIFT_PRODUCT_ID];
  if (!Array.isArray(list)) return [];
  const out: GiftPurchase[] = [];
  for (const p of list) {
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
  opts: { apiKey: string; entitlementId?: string; fetch?: FetchFn; now?: () => number },
): Promise<EntitlementState> {
  return computeEntitlement(await fetchSubscriber(userId, opts), opts.entitlementId ?? "couple_pro", (opts.now ?? Date.now)());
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
