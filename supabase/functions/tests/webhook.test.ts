import { assert, assertEquals } from "@std/assert";
import { hmacSha256Hex } from "../_shared/hmac.ts";
import { computeEntitlement } from "../_shared/revenuecat.ts";
import { collectUserIds } from "../_shared/users.ts";
import { handler, type WebhookDeps } from "../revenuecat-webhook/index.ts";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const NOW = 1_800_000_000_000;
const SECRET = "whsec";

function mk(opts: { env?: Record<string, string>; record?: string } = {}) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const fetched: string[] = [];
  const deps: WebhookDeps = {
    env: (k) => ({ RC_WEBHOOK_AUTH: "Bearer tok", RC_WEBHOOK_SIGNING_SECRET: SECRET, RC_SECRET_API_KEY: "sk", ...opts.env })[k],
    now: () => NOW,
    db: {
      rpc: (fn, args = {}) => {
        calls.push({ fn, args });
        return Promise.resolve({ data: fn === "svc_record_webhook_event" ? (opts.record ?? "new") : null, error: null });
      },
    },
    fetch: (url) => {
      fetched.push(url);
      return Promise.resolve(new Response(JSON.stringify({ subscriber: { entitlements: {} } })));
    },
  };
  return { deps, calls, fetched };
}

async function req(body: string, o: { t?: number; sig?: string | null; auth?: string; method?: string } = {}) {
  const t = o.t ?? NOW / 1000;
  const v1 = await hmacSha256Hex(SECRET, `${t}.${body}`);
  const headers = new Headers({ Authorization: o.auth ?? "Bearer tok" });
  if (o.sig !== null) headers.set("X-RevenueCat-Webhook-Signature", o.sig ?? `t=${t},v1=${v1}`);
  return new Request("http://x/", { method: o.method ?? "POST", headers, body: o.method === "GET" ? undefined : body });
}
const ev = (e: Record<string, unknown> = {}) =>
  JSON.stringify({ event: { id: "e1", type: "RENEWAL", app_user_id: A, environment: "PRODUCTION", ...e } });

Deno.test("valid signature accepted and reconciled", async () => {
  const m = mk();
  const r = await handler(await req(ev()), m.deps);
  assertEquals(r.status, 200);
  assertEquals(m.fetched.length, 1);
  assert(m.calls.some((c) => c.fn === "svc_apply_entitlement"));
  assertEquals(m.calls.at(-1)!.args.p_status, "processed");
});
Deno.test("tampered body rejected", async () => {
  const m = mk();
  const good = await req(ev());
  const sig = good.headers.get("X-RevenueCat-Webhook-Signature")!;
  const bad = new Request("http://x/", { method: "POST", headers: good.headers, body: ev({ id: "e2" }) });
  assertEquals((await handler(bad, m.deps)).status, 401);
  assert(sig);
  assertEquals(m.calls.length, 0);
});
Deno.test("stale and future timestamps rejected", async () => {
  const m = mk();
  assertEquals((await handler(await req(ev(), { t: NOW / 1000 - 301 }), m.deps)).status, 401);
  assertEquals((await handler(await req(ev(), { t: NOW / 1000 + 301 }), m.deps)).status, 401);
  assertEquals((await handler(await req(ev(), { t: NOW / 1000 - 299 }), m.deps)).status, 200);
});
Deno.test("missing signature header rejected when secret set; allowed when unset", async () => {
  assertEquals((await handler(await req(ev(), { sig: null }), mk().deps)).status, 401);
  const m = mk({ env: { RC_WEBHOOK_SIGNING_SECRET: "" } });
  assertEquals((await handler(await req(ev(), { sig: null }), m.deps)).status, 200);
});
Deno.test("bad Authorization rejected", async () => {
  assertEquals((await handler(await req(ev(), { auth: "Bearer nope" }), mk().deps)).status, 401);
});
Deno.test("non-POST 405", async () => {
  assertEquals((await handler(await req(ev(), { method: "GET" }), mk().deps)).status, 405);
});
Deno.test("duplicate returns duplicate and does not reconcile", async () => {
  const m = mk({ record: "duplicate_processed" });
  const r = await handler(await req(ev()), m.deps);
  assertEquals((await r.json()).status, "duplicate");
  assertEquals(m.fetched.length, 0);
  assertEquals(m.calls.length, 1);
});
Deno.test("TRANSFER reconciles both from and to", async () => {
  const m = mk();
  await handler(await req(ev({ type: "TRANSFER", app_user_id: undefined, transferred_from: [A, "$RCAnonymousID:abc"], transferred_to: [B] })), m.deps);
  assertEquals(m.fetched.length, 2);
  const applied = m.calls.filter((c) => c.fn === "svc_apply_entitlement").map((c) => c.args.p_user_id);
  assertEquals(applied.sort(), [A, B]);
});
Deno.test("sandbox dropped unless ALLOW_SANDBOX", async () => {
  const m = mk();
  await handler(await req(ev({ environment: "SANDBOX" })), m.deps);
  assertEquals(m.calls.length, 0);
  const m2 = mk({ env: { ALLOW_SANDBOX: "true" } });
  await handler(await req(ev({ environment: "SANDBOX" })), m2.deps);
  assert(m2.calls.length > 0);
});
Deno.test("waitUntil used when provided (responds before reconcile finishes)", async () => {
  const m = mk();
  let p: Promise<unknown> | undefined;
  m.deps.waitUntil = (x) => (p = x);
  const r = await handler(await req(ev()), m.deps);
  assertEquals(r.status, 200);
  await p;
  assertEquals(m.calls.at(-1)!.args.p_status, "processed");
});
Deno.test("failed reconcile marks failed", async () => {
  const m = mk();
  m.deps.fetch = () => Promise.resolve(new Response("x", { status: 500 }));
  await handler(await req(ev()), m.deps);
  assertEquals(m.calls.at(-1)!.args.p_status, "failed");
});

const sub = (ent: Record<string, unknown>, s: Record<string, unknown> = {}) => ({
  subscriber: { entitlements: { couple_pro: { product_identifier: "p", ...ent } }, subscriptions: { p: { store: "app_store", period_type: "normal", ...s } } },
});
const iso = (ms: number) => new Date(ms).toISOString();
Deno.test("entitlement: active, null expiry, grace, expired, none", () => {
  assertEquals(computeEntitlement(sub({ expires_date: iso(NOW + 1000) }), "couple_pro", NOW).isActive, true);
  assertEquals(computeEntitlement(sub({ expires_date: null }), "couple_pro", NOW).isActive, true);
  const g = computeEntitlement(sub({ expires_date: iso(NOW - 1000) }, { grace_period_expires_date: iso(NOW + 5000) }), "couple_pro", NOW);
  assertEquals([g.isActive, g.inGrace], [true, true]);
  assertEquals(computeEntitlement(sub({ expires_date: iso(NOW - 1000) }, { grace_period_expires_date: iso(NOW - 10) }), "couple_pro", NOW).isActive, false);
  assertEquals(computeEntitlement(sub({ expires_date: iso(NOW - 1000) }), "couple_pro", NOW).isActive, false);
  assertEquals(computeEntitlement({ subscriber: {} }, "couple_pro", NOW).isActive, false);
});
Deno.test("collectUserIds ignores anonymous, dedupes", () => {
  assertEquals(collectUserIds({ app_user_id: A, original_app_user_id: A, transferred_from: ["$RCAnonymousID:x"], transferred_to: [B] }), [A, B]);
  assertEquals(collectUserIds({ app_user_id: "$RCAnonymousID:x" }), []);
});

Deno.test("fails closed when no auth secrets configured", async () => {
  const m = mk({ env: { RC_WEBHOOK_AUTH: "", RC_WEBHOOK_SIGNING_SECRET: "" } });
  const res = await handler(new Request("http://x", { method: "POST", body: "{}" }), m.deps);
  assertEquals(res.status, 500);
});

Deno.test("ALLOW_SANDBOX also decides whether test purchases in the subscriber count", async () => {
  const active = async (env: Record<string, string>) => {
    const m = mk({ env });
    m.deps.fetch = () =>
      Promise.resolve(new Response(JSON.stringify(sub({ expires_date: iso(NOW + 1000) }, { is_sandbox: true }))));
    m.deps.env = (k) => ({ RC_WEBHOOK_AUTH: "Bearer tok", RC_SECRET_API_KEY: "sk", ...env })[k];
    await handler(await req(ev(), { sig: null }), m.deps);
    return m.calls.find((c) => c.fn === "svc_apply_entitlement")!.args.p_is_active;
  };
  assertEquals(await active({}), false);
  assertEquals(await active({ ALLOW_SANDBOX: "true" }), true);
});
