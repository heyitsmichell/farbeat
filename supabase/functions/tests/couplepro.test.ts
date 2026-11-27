import { assert, assertEquals } from "@std/assert";
import { computeEntitlement, giftPurchases } from "../_shared/revenuecat.ts";
import { reconcileEvent, type ReconcileDeps } from "../_shared/reconcile.ts";

const A = "11111111-1111-4111-8111-111111111111";
const NOW = 1_800_000_000_000;
const iso = (ms: number) => new Date(ms).toISOString();

const body = (o: Record<string, unknown>) => ({ subscriber: o });

function deps(subscriber: unknown) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const d: ReconcileDeps = {
    db: { rpc: (fn, args = {}) => { calls.push({ fn, args }); return Promise.resolve({ data: null, error: null }); } },
    fetch: () => Promise.resolve(new Response(JSON.stringify(subscriber))),
    now: () => NOW,
    apiKey: "sk",
    entitlementId: "couple_pro",
  };
  return { d, calls };
}

Deno.test("lifetime: non-expiring entitlement grants Pro and is flagged lifetime", () => {
  const st = computeEntitlement(
    body({
      entitlements: { couple_pro: { product_identifier: "couple_pro_lifetime", expires_date: null } },
      non_subscriptions: { couple_pro_lifetime: [{ id: "x", store: "app_store", purchase_date: iso(NOW - 1000) }] },
    }),
    "couple_pro",
    NOW,
  );
  assertEquals([st.isActive, st.lifetime, st.expiresAt, st.willRenew], [true, true, null, false]);
  assertEquals(st.store, "app_store");
});

Deno.test("trial: period_type and trial end stored; cancelled trial will not renew", () => {
  const mk = (extra: Record<string, unknown> = {}) =>
    body({
      entitlements: { couple_pro: { product_identifier: "couple_pro_annual", expires_date: iso(NOW + 5 * 86400000) } },
      subscriptions: { couple_pro_annual: { store: "app_store", period_type: "trial", ...extra } },
    });
  const st = computeEntitlement(mk(), "couple_pro", NOW);
  assertEquals([st.periodType, st.trialEndsAt, st.willRenew, st.lifetime], ["trial", iso(NOW + 5 * 86400000), true, false]);
  assertEquals(computeEntitlement(mk({ unsubscribe_detected_at: iso(NOW) }), "couple_pro", NOW).willRenew, false);
  const normal = computeEntitlement(
    body({
      entitlements: { couple_pro: { product_identifier: "p", expires_date: iso(NOW + 1000) } },
      subscriptions: { p: { store: "play_store", period_type: "normal" } },
    }),
    "couple_pro",
    NOW,
  );
  assertEquals([normal.periodType, normal.trialEndsAt], ["normal", null]);
});

Deno.test("reconcile passes trial fields to svc_apply_entitlement", async () => {
  const { d, calls } = deps(body({
    entitlements: { couple_pro: { product_identifier: "couple_pro_annual", expires_date: iso(NOW + 86400000) } },
    subscriptions: { couple_pro_annual: { store: "app_store", period_type: "trial" } },
  }));
  assert(await reconcileEvent("e1", { app_user_id: A }, d));
  const c = calls.find((x) => x.fn === "svc_apply_entitlement")!;
  assertEquals([c.args.p_period_type, c.args.p_trial_ends_at, c.args.p_will_renew], ["trial", iso(NOW + 86400000), true]);
  assertEquals(calls.at(-1)!.args.p_status, "processed");
});

Deno.test("gift purchase in non_subscriptions applies once per transaction; gift product is not a plain entitlement", async () => {
  const sub = body({
    entitlements: { couple_pro: { product_identifier: "couple_pro_gift_year", expires_date: iso(NOW + 86400000) } },
    non_subscriptions: {
      couple_pro_gift_year: [{ id: "rc1", store_transaction_id: "T1", purchase_date: iso(NOW - 5000), store: "app_store" }],
    },
  });
  assertEquals(giftPurchases(sub), [{ transactionId: "T1", purchasedAt: iso(NOW - 5000) }]);
  const { d, calls } = deps(sub);
  assert(await reconcileEvent("e2", {
    app_user_id: A, type: "NON_RENEWING_PURCHASE", product_id: "couple_pro_gift_year",
    transaction_id: "T1", purchased_at_ms: NOW - 5000,
  }, d));
  assertEquals(calls.find((x) => x.fn === "svc_apply_entitlement")!.args.p_is_active, false);
  const gifts = calls.filter((x) => x.fn === "svc_apply_gift");
  assertEquals(gifts.length, 1);
  assertEquals(gifts[0].args, { p_user: A, p_transaction_id: "T1", p_purchased_at: iso(NOW - 5000) });
});

Deno.test("gift event applied from the event when the subscriber API lags", async () => {
  const { d, calls } = deps(body({ entitlements: {} }));
  assert(await reconcileEvent("e3", {
    app_user_id: A, type: "NON_RENEWING_PURCHASE", product_id: "couple_pro_gift_year",
    transaction_id: "T9", purchased_at_ms: NOW,
  }, d));
  const gifts = calls.filter((x) => x.fn === "svc_apply_gift");
  assertEquals(gifts.length, 1);
  assertEquals(gifts[0].args.p_transaction_id, "T9");
});

Deno.test("unknown product purchase is ignored", async () => {
  const { d, calls } = deps(body({
    entitlements: {},
    non_subscriptions: { some_other_product: [{ id: "z", store_transaction_id: "Z", purchase_date: iso(NOW) }] },
  }));
  assert(await reconcileEvent("e4", {
    app_user_id: A, type: "NON_RENEWING_PURCHASE", product_id: "some_other_product",
    transaction_id: "Z", purchased_at_ms: NOW,
  }, d));
  assertEquals(calls.filter((x) => x.fn === "svc_apply_gift").length, 0);
  assertEquals(calls.find((x) => x.fn === "svc_apply_entitlement")!.args.p_is_active, false);
});

Deno.test("gift RPC failure marks the event failed (fail closed, retried)", async () => {
  const sub = body({
    entitlements: {},
    non_subscriptions: { couple_pro_gift_year: [{ id: "rc1", store_transaction_id: "T1", purchase_date: iso(NOW) }] },
  });
  const calls: string[] = [];
  const d: ReconcileDeps = {
    db: {
      rpc: (fn, args = {}) => {
        calls.push(fn === "svc_mark_webhook_event" ? String(args.p_status) : fn);
        return Promise.resolve({ data: null, error: fn === "svc_apply_gift" ? { message: "boom" } : null });
      },
    },
    fetch: () => Promise.resolve(new Response(JSON.stringify(sub))),
    now: () => NOW, apiKey: "sk", entitlementId: "couple_pro",
  };
  assertEquals(await reconcileEvent("e5", { app_user_id: A }, d), false);
  assertEquals(calls.at(-1), "failed");
});
