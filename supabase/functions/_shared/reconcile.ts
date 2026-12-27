import { collectUserIds, isUuid } from "./users.ts";
import {
  computeEntitlement,
  type EntitlementState,
  fetchSubscriber,
  type FetchFn,
  GIFT_PRODUCT_ID,
  giftPurchases,
  type GiftPurchase,
} from "./revenuecat.ts";
import { logger } from "./log.ts";

export interface Rpc {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }>;
}
export interface ReconcileDeps {
  db: Rpc;
  fetch?: FetchFn;
  now?: () => number;
  apiKey: string;
  entitlementId: string;
  /** Test purchases (App Review, TestFlight, Play testers) count only when true. */
  allowSandbox?: boolean;
}

export async function reconcileUserFull(
  userId: string,
  d: ReconcileDeps,
): Promise<{ state: EntitlementState; gifts: GiftPurchase[] }> {
  const body = await fetchSubscriber(userId, { apiKey: d.apiKey, fetch: d.fetch });
  const st = computeEntitlement(body, d.entitlementId, (d.now ?? Date.now)(), d.allowSandbox);
  const { error } = await d.db.rpc("svc_apply_entitlement", {
    p_user_id: userId,
    p_is_active: st.isActive,
    p_expires_at: st.expiresAt,
    p_product_id: st.productId,
    p_store: st.store,
    p_period_type: st.periodType,
    p_in_grace: st.inGrace,
    p_trial_ends_at: st.trialEndsAt,
    p_will_renew: st.willRenew,
  });
  if (error) throw new Error(`apply_entitlement: ${error.message}`);
  const gifts = giftPurchases(body, d.allowSandbox);
  for (const g of gifts) await applyGift(userId, g.transactionId, g.purchasedAt, d);
  return { state: st, gifts };
}

export async function reconcileUser(userId: string, d: ReconcileDeps): Promise<EntitlementState> {
  return (await reconcileUserFull(userId, d)).state;
}

/** svc_apply_gift is idempotent on the transaction id, so replays and double delivery are harmless. */
export async function applyGift(userId: string, transactionId: string, purchasedAt: string, d: ReconcileDeps): Promise<void> {
  const { error } = await d.db.rpc("svc_apply_gift", {
    p_user: userId,
    p_transaction_id: transactionId,
    p_purchased_at: purchasedAt,
  });
  if (error) throw new Error(`apply_gift: ${error.message}`);
}

// deno-lint-ignore no-explicit-any
async function revokeGift(event: any, d: ReconcileDeps): Promise<void> {
  const user = String(event.app_user_id ?? "").toLowerCase();
  const txn = event.transaction_id ?? event.store_transaction_id ?? null;
  const at = typeof event.purchased_at_ms === "number" ? new Date(event.purchased_at_ms).toISOString() : null;
  // An anonymous RevenueCat id never owns a gift, and would make the call fail for ever.
  if (!isUuid(user) || (!txn && !at)) {
    logger.warn("gift_revoke_skipped");
    return;
  }
  const { data, error } = await d.db.rpc("svc_revoke_gift", { p_user: user, p_transaction_id: txn, p_purchased_at: at });
  if (error) throw new Error(`revoke_gift: ${error.message}`);
  if (data === false) logger.warn("gift_revoke_not_found");
}

/** Reconcile every user in the event, then mark processed/failed. Never throws. */
// deno-lint-ignore no-explicit-any
export async function reconcileEvent(eventId: string, event: any, d: ReconcileDeps): Promise<boolean> {
  try {
    const users = collectUserIds(event);
    const results = new Map<string, GiftPurchase[]>();
    for (const u of users) results.set(u, (await reconcileUserFull(u, d)).gifts);
    // NON_RENEWING_PURCHASE fallback for when the subscriber API lags behind the event.
    const testDropped = !d.allowSandbox && String(event?.environment ?? "").toUpperCase() === "SANDBOX";
    if (event?.type === "NON_RENEWING_PURCHASE" && event?.product_id === GIFT_PRODUCT_ID && !testDropped) {
      const u = String(event.app_user_id ?? "").toLowerCase();
      const txn = event.transaction_id ?? event.store_transaction_id;
      const at = typeof event.purchased_at_ms === "number" ? event.purchased_at_ms : NaN;
      const known = results.get(u);
      if (known && typeof txn === "string" && txn && !Number.isNaN(at)
          && !known.some((g) => g.transactionId === txn || Math.abs(Date.parse(g.purchasedAt) - at) < 2000)) {
        await applyGift(u, txn, new Date(at).toISOString(), d);
      }
    }
    // A one-time purchase can only be cancelled by a refund. A failed revoke fails the event, so it is retried.
    if (event?.type === "CANCELLATION" && event?.product_id === GIFT_PRODUCT_ID) await revokeGift(event, d);
    await d.db.rpc("svc_mark_webhook_event", { p_event_id: eventId, p_status: "processed", p_error: null });
    logger.info("reconciled", { event_id: eventId, users: users.length });
    return true;
  } catch (e) {
    const msg = (e as Error).message.slice(0, 200);
    logger.error("reconcile_failed", { event_id: eventId, error: msg });
    await d.db.rpc("svc_mark_webhook_event", { p_event_id: eventId, p_status: "failed", p_error: msg });
    return false;
  }
}
