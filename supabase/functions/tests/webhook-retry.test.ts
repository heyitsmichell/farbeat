import { assert, assertEquals } from "@std/assert";
import { handler as retry } from "../webhook-retry/index.ts";

const req = (auth: string) => new Request("http://x/", { method: "POST", headers: { Authorization: auth } });

Deno.test("retry requires cron secret and reconciles pending", async () => {
  const U = "11111111-1111-4111-8111-111111111111";
  const calls: string[] = [];
  const deps = {
    env: (k: string) => ({ CRON_SECRET: "c", RC_SECRET_API_KEY: "k" })[k],
    db: { rpc: (fn: string) => { calls.push(fn); return Promise.resolve({ data: fn === "svc_pending_webhook_events" ? [{ event_id: "e", payload: { event: { app_user_id: U } } }] : null, error: null }); } },
    fetch: () => Promise.resolve(new Response(JSON.stringify({ subscriber: {} }))),
  };
  const mk = (a: string) => new Request("http://x/", { method: "POST", headers: { Authorization: a } });
  assertEquals((await retry(mk("Bearer x"), deps)).status, 401);
  assertEquals((await (await retry(mk("Bearer c"), deps)).json()).processed, 1);
  assert(calls.includes("svc_apply_entitlement"));
});

Deno.test("webhook-retry releases only the failed entitlement refreshes", async () => {
  const released: string[][] = [];
  const db = {
    rpc: (fn: string, args?: Record<string, unknown>) => {
      if (fn === "svc_release_entitlement_refresh") released.push(args!.p_ids as string[]);
      const data = fn === "svc_claim_entitlement_refreshes"
        ? [{ id: "ok-1", recipient_id: "user-ok" }, { id: "bad-1", recipient_id: "user-bad" }]
        : fn === "svc_pending_webhook_events" ? [] : null;
      return Promise.resolve({ data, error: null });
    },
  };
  const res = await retry(req("Bearer c"), {
    env: (k: string) => ({ CRON_SECRET: "c", RC_SECRET_API_KEY: "k" })[k],
    db,
    fetch: (u: string | URL | Request) =>
      String(u).includes("user-bad") ? Promise.reject(new Error("boom")) : Promise.resolve(new Response(JSON.stringify({ subscriber: {} }))),
  });
  const body = await res.json();
  assertEquals(body.refreshed, 1);
  assertEquals(body.refresh_failed, 1);
  assertEquals(released, [["bad-1"]]);
});

Deno.test("webhook-retry passes ALLOW_SANDBOX on to reconciling", async () => {
  const active = async (allow?: string) => {
    let got: unknown;
    const res = await retry(req("Bearer c"), {
      env: (k: string) => ({ CRON_SECRET: "c", RC_SECRET_API_KEY: "k", ALLOW_SANDBOX: allow })[k],
      db: {
        rpc: (fn: string, args?: Record<string, unknown>) => {
          if (fn === "svc_apply_entitlement") got = args!.p_is_active;
          const data = fn === "svc_pending_webhook_events" ? [{ event_id: "e", payload: { event: { app_user_id: "11111111-1111-4111-8111-111111111111" } } }] : null;
          return Promise.resolve({ data, error: null });
        },
      },
      fetch: () =>
        Promise.resolve(new Response(JSON.stringify({
          subscriber: {
            entitlements: { couple_pro: { product_identifier: "p", expires_date: null } },
            subscriptions: { p: { is_sandbox: true } },
          },
        }))),
    });
    await res.body?.cancel();
    return got;
  };
  assertEquals(await active(), false);
  assertEquals(await active("true"), true);
});
