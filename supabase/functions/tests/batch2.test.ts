import { assert, assertEquals } from "@std/assert";
import { handler as dispatch } from "../notify-dispatch/index.ts";
import { handler as del } from "../delete-account/index.ts";
import { handler as purge, type StorageLike } from "../purge-archived/index.ts";
import { handler as retry } from "../webhook-retry/index.ts";
import { clearApnsJwtCache, getApnsJwt, isValidApnsToken, sendLiveActivity } from "../_shared/apns.ts";

const req = (auth: string) => new Request("http://x/", { method: "POST", headers: { Authorization: auth } });
const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
const jwt = (amr?: unknown) => `${b64({ alg: "none" })}.${b64(amr === undefined ? {} : { amr })}.x`;
const NOW = 1_800_000_000_000;
const nowSec = NOW / 1000;

function dueRow(id: string, tokens: string[]) {
  return { id, recipient_id: "r", tokens, title: "t", body: "b", data: {}, silent: false, collapse_key: null };
}

Deno.test("dispatch marks only accepted ids, prunes DeviceNotRegistered, leaves failures, uses timeout", async () => {
  const rows = [dueRow("ok", ["tok-ok"]), dueRow("dead", ["tok-dead"]), dueRow("fail", ["tok-fail"])];
  let marked: string[] = [];
  const deleted: string[] = [];
  let signal: AbortSignal | null | undefined;
  const deps = {
    env: (k: string) => ({ CRON_SECRET: "c" })[k],
    db: {
      rpc: (fn: string, args?: Record<string, unknown>) => {
        if (fn === "svc_mark_notifications_sent") marked = args!.p_ids as string[];
        return Promise.resolve({ data: fn === "svc_claim_due_notifications" ? rows : null, error: null });
      },
      from: (t: string) => {
        assertEquals(t, "push_tokens");
        return { delete: () => ({ eq: (_c: string, v: string) => { deleted.push(v); return Promise.resolve({ error: null }); } }) };
      },
    },
    fetch: (_u: string, init?: RequestInit) => {
      signal = init?.signal;
      return Promise.resolve(new Response(JSON.stringify({
        data: [{ status: "ok" }, { status: "error", details: { error: "DeviceNotRegistered" } }, { status: "error", details: { error: "MessageRateExceeded" } }],
      })));
    },
  };
  const r = await dispatch(req("Bearer c"), deps);
  const body = await r.json();
  assertEquals([...marked].sort(), ["dead", "ok"]);
  assertEquals(deleted, ["tok-dead"]);
  assertEquals(body.sent, 1);
  assert(signal instanceof AbortSignal);
});

Deno.test("dispatch leaves everything unmarked when the Expo chunk fails", async () => {
  let marked = false;
  const deps = {
    env: (k: string) => ({ CRON_SECRET: "c" })[k],
    db: {
      rpc: (fn: string) => {
        if (fn === "svc_mark_notifications_sent") marked = true;
        return Promise.resolve({ data: fn === "svc_claim_due_notifications" ? [dueRow("a", ["t"])] : null, error: null });
      },
    },
    fetch: () => Promise.resolve(new Response("boom", { status: 500 })),
  };
  await dispatch(req("Bearer c"), deps);
  assertEquals(marked, false);
});

Deno.test("purge counts only successful removals and reports failures", async () => {
  const tree: Record<string, { name: string; id: string | null }[]> = {
    "memories|c1": [{ name: "a.jpg", id: "1" }, { name: "b.jpg", id: "2" }],
    "voices|c1": [{ name: "v.m4a", id: "3" }],
  };
  const storage: StorageLike = {
    from: (b) => ({
      list: (p) => Promise.resolve({ data: tree[`${b}|${p}`] ?? [], error: null }),
      remove: () => Promise.resolve({ error: b === "voices" ? { message: "nope" } : null }),
    }),
  };
  const deps = { env: () => "c", storage, db: { rpc: () => Promise.resolve({ data: [{ couple_id: "c1" }], error: null }) } };
  const body = await (await purge(req("Bearer c"), deps)).json();
  assertEquals(body.files, 2);
  assertEquals(body.failures, 1);
});

Deno.test("purge reports list errors and reconciles orphan prefixes", async () => {
  const orphan = "11111111-1111-1111-1111-111111111111";
  const live = "22222222-2222-2222-2222-222222222222";
  const removed: string[] = [];
  const storage: StorageLike = {
    from: (b) => ({
      list: (p) => {
        if (b === "doodles") return Promise.resolve({ data: null, error: { message: "x" } });
        if (p === "") return Promise.resolve({ data: b === "memories" ? [{ name: orphan, id: null }, { name: live, id: null }] : [], error: null });
        if (p === orphan) return Promise.resolve({ data: [{ name: "f.jpg", id: "9" }], error: null });
        return Promise.resolve({ data: [], error: null });
      },
      remove: (p) => { removed.push(...p); return Promise.resolve({ error: null }); },
    }),
  };
  const db = {
    rpc: () => Promise.resolve({ data: [], error: null }),
    from: () => ({ select: () => ({ in: () => Promise.resolve({ data: [{ id: live }], error: null }) }) }),
  };
  const body = await (await purge(req("Bearer c"), { env: () => "c", storage, db })).json();
  assertEquals(removed, [`${orphan}/f.jpg`]);
  assertEquals(body.orphans, 1);
  assertEquals(body.files, 1);
});

function delDeps(over: Record<string, unknown> = {}) {
  const st = { rpc: 0, authDeleted: false };
  const deps = {
    env: () => undefined,
    getUserId: () => Promise.resolve("u1"),
    db: { rpc: () => { st.rpc++; return Promise.resolve({ data: ["memories/c/a.jpg"], error: null }); } },
    removeStorage: () => Promise.resolve(),
    deleteAuthUser: () => { st.authDeleted = true; return Promise.resolve(); },
    now: () => NOW,
    ...over,
  };
  return { deps, st };
}

Deno.test("delete-account rejects missing or stale amr with 403 reauth_required", async () => {
  for (const amr of [undefined, [], [{ method: "otp", timestamp: nowSec - 301 }], [{ method: "password", timestamp: nowSec }]]) {
    const { deps, st } = delDeps();
    const r = await del(req(`Bearer ${jwt(amr)}`), deps);
    assertEquals(r.status, 403);
    assertEquals(await r.json(), { error: "reauth_required" });
    assertEquals(st.rpc, 0);
    assertEquals(st.authDeleted, false);
  }
  const { deps } = delDeps();
  assertEquals((await del(req("Bearer not-a-jwt"), deps)).status, 403);
});

Deno.test("delete-account proceeds with a fresh otp amr and survives storage failure", async () => {
  const { deps, st } = delDeps({ removeStorage: () => Promise.reject(new Error("storage down")) });
  const r = await del(req(`Bearer ${jwt([{ method: "otp", timestamp: nowSec - 60 }])}`), deps);
  assertEquals(r.status, 200);
  assertEquals(await r.json(), { deleted: true });
  assertEquals(st.authDeleted, true);
});

async function makePem(): Promise<string> {
  const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]);
  const der = new Uint8Array(await crypto.subtle.exportKey("pkcs8", kp.privateKey));
  let s = "";
  for (const c of der) s += String.fromCharCode(c);
  return `-----BEGIN PRIVATE KEY-----\n${btoa(s)}\n-----END PRIVATE KEY-----`;
}

Deno.test("apns JWT is cached across sends, escaped-newline PEM works, invalid token skipped", async () => {
  clearApnsJwtCache();
  const pem = (await makePem()).replaceAll("\n", "\\n");
  const cfg = { keyId: "K1", teamId: "T1", p8: pem, bundleId: "app.x" };
  const auths: string[] = [];
  let signal: AbortSignal | null | undefined;
  const f = (_u: string, init?: RequestInit) => {
    auths.push((init!.headers as Record<string, string>).authorization);
    signal = init?.signal;
    return Promise.resolve(new Response(null, { status: 200 }));
  };
  const tok = "a".repeat(64);
  const r1 = await sendLiveActivity(tok, {}, cfg, f, 1000);
  const r2 = await sendLiveActivity(tok, {}, cfg, f, 1100);
  assert(r1.ok && r2.ok);
  assertEquals(auths[0], auths[1]);
  assert(signal instanceof AbortSignal);
  const j3 = await getApnsJwt("K1", "T1", pem, 1000 + 3001);
  assert(`bearer ${j3}` !== auths[0]);
  const before = auths.length;
  const bad = await sendLiveActivity("../evil?x=1", {}, cfg, f, 1200);
  assertEquals([bad.ok, bad.skipped], [false, true]);
  assertEquals(auths.length, before);
  assert(isValidApnsToken("0f".repeat(32)) && !isValidApnsToken("zz") && !isValidApnsToken("a".repeat(201)));
});

Deno.test("purge reconcile looks up couples in chunks of 100 and a failed chunk removes nothing", async () => {
  const mkIds = () => Array.from({ length: 250 }, (_, i) => `00000000-0000-0000-0000-${String(i).padStart(12, "0")}`);
  const run = async (failOn: number) => {
    const ids = mkIds();
    const removed: string[] = [];
    let lookups = 0;
    const storage: StorageLike = {
      from: (b) => ({
        list: (p) => Promise.resolve({ data: p === "" && b === "memories" ? ids.map((name) => ({ name, id: null })) : [], error: null }),
        remove: (p) => { removed.push(...p); return Promise.resolve({ error: null }); },
      }),
    };
    const db = {
      rpc: () => Promise.resolve({ data: [], error: null }),
      from: () => ({
        select: () => ({
          in: (_c: string, v: string[]) => {
            lookups++;
            return Promise.resolve(lookups === failOn ? { data: null, error: { message: "x" } } : { data: failOn ? [] : v.map((id) => ({ id })), error: null });
          },
        }),
      }),
    };
    await purge(req("Bearer c"), { env: () => "c", storage, db });
    return { lookups, removed };
  };
  assertEquals((await run(0)).lookups, 3);
  const bad = await run(2);
  assertEquals(bad.removed, []);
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
