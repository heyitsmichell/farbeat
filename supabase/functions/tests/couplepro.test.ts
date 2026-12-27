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

const PRO = "couple_pro";
const later = iso(NOW + 86400000);
const lifetimeBody = (...flags: (boolean | undefined)[]) =>
  body({
    entitlements: { couple_pro: { product_identifier: "couple_pro_lifetime", expires_date: null } },
    non_subscriptions: {
      couple_pro_lifetime: flags.map((is_sandbox, i) => ({ id: `p${i}`, store: is_sandbox ? "test_store" : "app_store", is_sandbox })),
    },
  });
const subBody = (is_sandbox?: boolean) =>
  body({
    entitlements: { couple_pro: { product_identifier: "couple_pro_annual", expires_date: later } },
    subscriptions: { couple_pro_annual: { store: "app_store", period_type: "normal", expires_date: later, is_sandbox } },
  });

Deno.test("test purchases: a test subscription counts only when allowed; a missing flag is real", () => {
  assertEquals(computeEntitlement(subBody(true), PRO, NOW).isActive, false);
  assertEquals(computeEntitlement(subBody(true), PRO, NOW, true).isActive, true);
  assertEquals(computeEntitlement(subBody(false), PRO, NOW).isActive, true);
  assertEquals(computeEntitlement(subBody(undefined), PRO, NOW).isActive, true);
});

Deno.test("test purchases: lifetime needs one real purchase", () => {
  assertEquals(computeEntitlement(lifetimeBody(true, true), PRO, NOW).isActive, false);
  assertEquals(computeEntitlement(lifetimeBody(true), PRO, NOW, true).isActive, true);
  const mixed = computeEntitlement(lifetimeBody(true, false), PRO, NOW);
  assertEquals([mixed.isActive, mixed.lifetime, mixed.store], [true, true, "app_store"]);
  assertEquals(computeEntitlement(lifetimeBody(undefined), PRO, NOW).isActive, true);
});

Deno.test("test purchases: a test lifetime does not hide a real running subscription", () => {
  const mk = (expires: string) =>
    body({
      entitlements: { couple_pro: { product_identifier: "couple_pro_lifetime", expires_date: null } },
      non_subscriptions: { couple_pro_lifetime: [{ id: "t", is_sandbox: true }] },
      subscriptions: { couple_pro_monthly: { store: "play_store", period_type: "normal", expires_date: expires, is_sandbox: false } },
    });
  const st = computeEntitlement(mk(later), PRO, NOW);
  assertEquals([st.isActive, st.productId, st.expiresAt, st.lifetime, st.store], [true, "couple_pro_monthly", later, false, "play_store"]);
  assertEquals(computeEntitlement(mk(iso(NOW - 1000)), PRO, NOW).isActive, false);
  assertEquals(computeEntitlement(mk(later), PRO, NOW, true).productId, "couple_pro_lifetime");
});

const giftList = body({
  entitlements: {},
  non_subscriptions: {
    couple_pro_gift_year: [
      { id: "a", store_transaction_id: "REAL", purchase_date: iso(NOW - 9000) },
      { id: "b", store_transaction_id: "TEST", purchase_date: iso(NOW - 5000), is_sandbox: true },
    ],
  },
});

Deno.test("test purchases: test gifts are skipped unless allowed, also in the event fallback", async () => {
  assertEquals(giftPurchases(giftList).map((g) => g.transactionId), ["REAL"]);
  assertEquals(giftPurchases(giftList, true).map((g) => g.transactionId), ["REAL", "TEST"]);
  const event = {
    app_user_id: A, type: "NON_RENEWING_PURCHASE", product_id: "couple_pro_gift_year",
    transaction_id: "TEST", purchased_at_ms: NOW - 5000, environment: "SANDBOX",
  };
  const applied = async (allowSandbox: boolean) => {
    const { d, calls } = deps(giftList);
    assert(await reconcileEvent("s1", event, { ...d, allowSandbox }));
    return calls.filter((c) => c.fn === "svc_apply_gift").map((c) => c.args.p_transaction_id);
  };
  assertEquals(await applied(false), ["REAL"]);
  assertEquals(await applied(true), ["REAL", "TEST"]);
});

const refund = {
  app_user_id: A.toUpperCase(), type: "CANCELLATION", product_id: "couple_pro_gift_year",
  transaction_id: "T1", purchased_at_ms: NOW - 5000,
};

function refundDeps(answer: { data: unknown; error: { message: string } | null }) {
  const calls: [string, Record<string, unknown>][] = [];
  const d: ReconcileDeps = {
    db: { rpc: (fn, args = {}) => (calls.push([fn, args]), Promise.resolve(fn === "svc_revoke_gift" ? answer : { data: null, error: null })) },
    fetch: () => Promise.resolve(new Response(JSON.stringify({ subscriber: {} }))),
    now: () => NOW, apiKey: "sk", entitlementId: PRO,
  };
  return { d, calls };
}

Deno.test("refund: a cancelled gift is revoked after reconciling", async () => {
  const { d, calls } = refundDeps({ data: true, error: null });
  assert(await reconcileEvent("r1", refund, d));
  assertEquals(calls.map((c) => c[0]), ["svc_apply_entitlement", "svc_revoke_gift", "svc_mark_webhook_event"]);
  assertEquals(calls[1][1], { p_user: A, p_transaction_id: "T1", p_purchased_at: iso(NOW - 5000) });
  const store = refundDeps({ data: false, error: null });
  assert(await reconcileEvent("r2", { ...refund, transaction_id: undefined, store_transaction_id: "S1" }, store.d));
  assertEquals(store.calls[1][1].p_transaction_id, "S1");
});

Deno.test("refund: a failed revoke marks the event failed", async () => {
  const { d, calls } = refundDeps({ data: null, error: { message: "boom" } });
  assertEquals(await reconcileEvent("r3", refund, d), false);
  assertEquals(calls.at(-1)![1].p_status, "failed");
});

Deno.test("refund: other products, other events and anonymous ids revoke nothing", async () => {
  for (const event of [
    { ...refund, product_id: "couple_pro_annual" },
    { ...refund, type: "RENEWAL" },
    { ...refund, app_user_id: "$RCAnonymousID:x" },
  ]) {
    const { d, calls } = refundDeps({ data: true, error: null });
    assert(await reconcileEvent("r4", event, d));
    assert(!calls.some((c) => c[0] === "svc_revoke_gift"));
  }
});
