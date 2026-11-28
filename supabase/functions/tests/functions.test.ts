import { assert, assertEquals } from "@std/assert";
import { buildMessages, chunk, type Due, handler as dispatch } from "../notify-dispatch/index.ts";
import { groupByBucket, handler as del } from "../delete-account/index.ts";
import { handler as purge, listAll, type StorageLike } from "../purge-archived/index.ts";
import { handler as retry } from "../webhook-retry/index.ts";

const base: Due = { id: "n1", recipient_id: "r", tokens: ["ExponentPushToken[a]", "ExponentPushToken[b]"], title: "Hi", body: "There", data: { k: 1 }, silent: false, collapse_key: "vibe" };

const freshJwt = () => {
  const b = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, "");
  return `${b({ alg: "none" })}.${b({ amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }] })}.x`;
};
const okTickets = (n: number) => new Response(JSON.stringify({ data: Array.from({ length: n }, () => ({ status: "ok" })) }));

Deno.test("silent vs alert messages", () => {
  const s = buildMessages({ ...base, silent: true });
  assertEquals(s.length, 2);
  assertEquals(s[0]._contentAvailable, true);
  assertEquals(s[0].priority, "normal");
  assert(!("title" in s[0]) && !("body" in s[0]));
  const a = buildMessages(base);
  assertEquals([a[0].title, a[0].body, a[0].collapseId, a[0]._contentAvailable], ["Hi", "There", "vibe", undefined]);
  assertEquals(a[0].channelId, "default"); // QA-O17: must match the app's Android channel
  assert(!("channelId" in s[0]));
});
Deno.test("chunk by 100", () => {
  assertEquals(chunk(Array.from({ length: 250 }, (_, i) => i), 100).map((c) => c.length), [100, 100, 50]);
});
Deno.test("dispatch requires cron bearer, sends, marks sent", async () => {
  const calls: string[] = [];
  const bodies: unknown[][] = [];
  const deps = {
    env: (k: string) => ({ CRON_SECRET: "c" })[k],
    db: { rpc: (fn: string) => { calls.push(fn); return Promise.resolve({ data: fn === "svc_claim_due_notifications" ? [base] : null, error: null }); } },
    fetch: (_u: string, init?: RequestInit) => { const b = JSON.parse(init!.body as string); bodies.push(b); return Promise.resolve(okTickets(b.length)); },
  };
  const mkReq = (a?: string) => new Request("http://x/", { method: "POST", headers: a ? { Authorization: a } : {} });
  assertEquals((await dispatch(mkReq("Bearer bad"), deps)).status, 401);
  assertEquals((await dispatch(mkReq(), deps)).status, 401);
  const r = await dispatch(mkReq("Bearer c"), deps);
  assertEquals((await r.json()).sent, 2);
  assertEquals(bodies[0].length, 2);
  assertEquals(calls.at(-1), "svc_mark_notifications_sent");
});
Deno.test("delete-account flow", async () => {
  const removed: [string, string[]][] = [];
  let authDeleted = "", rcUrl = "";
  const deps = {
    env: (k: string) => ({ RC_SECRET_API_KEY: "sk" })[k],
    getUserId: (j: string) => Promise.resolve(j === "bad" ? null : "uid1"),
    db: { rpc: () => Promise.resolve({ data: ["memories/c/u/1.jpg", "avatars/u/2.jpg"], error: null }) },
    removeStorage: (b: string, p: string[]) => { removed.push([b, p]); return Promise.resolve(); },
    deleteAuthUser: (u: string) => { authDeleted = u; return Promise.resolve(); },
    fetch: (u: string) => { rcUrl = u; return Promise.resolve(new Response("", { status: 404 })); },
  };
  const mk = (a: string) => new Request("http://x/", { method: "POST", headers: { Authorization: a } });
  assertEquals((await del(mk("Bearer bad"), deps)).status, 401);
  const r = await del(mk(`Bearer ${freshJwt()}`), deps);
  assertEquals(await r.json(), { deleted: true });
  assertEquals(removed, [["memories", ["c/u/1.jpg"]], ["avatars", ["u/2.jpg"]]]);
  assertEquals(authDeleted, "uid1");
  assert(rcUrl.endsWith("/subscribers/uid1"));
  assertEquals((await del(new Request("http://x/", { method: "OPTIONS" }), deps)).status, 204);
  assertEquals(groupByBucket(["a/b/c"]).get("a"), ["b/c"]);
});
Deno.test("purge lists recursively and removes", async () => {
  const tree: Record<string, { name: string; id: string | null }[]> = {
    "c1": [{ name: "u1", id: null }], "c1/u1": [{ name: "a.jpg", id: "x" }],
  };
  const removed: string[][] = [];
  const storage: StorageLike = {
    from: () => ({
      list: (p) => Promise.resolve({ data: tree[p] ?? [], error: null }),
      remove: (p) => { removed.push(p); return Promise.resolve({ error: null }); },
    }),
  };
  assertEquals(await listAll(storage, "memories", "c1"), ["c1/u1/a.jpg"]);
  const deps = { env: () => "c", storage, db: { rpc: () => Promise.resolve({ data: [{ couple_id: "c1" }], error: null }) } };
  const r = await purge(new Request("http://x/", { method: "POST", headers: { Authorization: "Bearer c" } }), deps);
  assertEquals((await r.json()).files, 3);
  assertEquals(removed.length, 3);
});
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

Deno.test("hug kind: alert carries copy + kind/ids in data, collapse key kept", () => {
  const hug: Due = {
    id: "h1", recipient_id: "r", tokens: ["ExponentPushToken[a]"], title: "Sam", body: "Sam sent you a hug 🤗",
    data: { kind: "hug", couple_id: "c1", sender_id: "s1", client_id: "k1" }, silent: false, collapse_key: "hug",
  };
  const [m] = buildMessages(hug);
  assertEquals([m.title, m.body, m.priority, m.sound, m.collapseId], ["Sam", "Sam sent you a hug 🤗", "high", "default", "hug"]);
  assertEquals(m.data, { kind: "hug", couple_id: "c1", sender_id: "s1", client_id: "k1" });
});
Deno.test("hug kind: asleep recipient gets silent push (no copy), data still routes", () => {
  const hug: Due = {
    id: "h2", recipient_id: "r", tokens: ["t"], title: null, body: null,
    data: { kind: "hug", sender_id: "s1" }, silent: true, collapse_key: "hug",
  };
  const [m] = buildMessages(hug);
  assertEquals([m._contentAvailable, m.priority, m.title, m.sound, m.collapseId], [true, "normal", undefined, undefined, undefined]);
  assertEquals(m.data, { kind: "hug", sender_id: "s1" });
});
Deno.test("hug kind: dispatched via Expo like any other kind; unknown kind also safe", async () => {
  const bodies: Record<string, unknown>[][] = [];
  const rows: Due[] = [
    { id: "a", recipient_id: "r", tokens: ["t1"], title: "Sam", body: "Sam sent you a hug 🤗", data: { kind: "hug" }, silent: false, collapse_key: "hug" },
    { id: "b", recipient_id: "r", tokens: ["t2"], title: "X", body: "Y", data: { kind: "future_kind_zzz" }, silent: false, collapse_key: null },
    { id: "c", recipient_id: "r", tokens: ["t3"], title: null, body: null, data: null, silent: false, collapse_key: null },
  ];
  const deps = {
    env: (k: string) => ({ CRON_SECRET: "c" })[k],
    db: { rpc: (fn: string) => Promise.resolve({ data: fn === "svc_claim_due_notifications" ? rows : null, error: null }) },
    fetch: (_u: string, init?: RequestInit) => { const b = JSON.parse(init!.body as string); bodies.push(b); return Promise.resolve(okTickets(b.length)); },
  };
  const r = await dispatch(new Request("http://x/", { method: "POST", headers: { Authorization: "Bearer c" } }), deps);
  assertEquals((await r.json()).sent, 3);
  assertEquals(bodies[0].map((m) => m.to), ["t1", "t2", "t3"]);
  assertEquals(bodies[0][0].body, "Sam sent you a hug 🤗");
});

Deno.test("doodle: silent data-only push, no copy, carries kind + doodle_id", () => {
  const n: Due = { id: "1", recipient_id: "r", tokens: ["t"], title: null, body: null, silent: true, collapse_key: "doodle",
    data: { kind: "doodle", couple_id: "c", sender_id: "s", doodle_id: "d1" } };
  const [m] = buildMessages(n);
  assertEquals(m.title, undefined);
  assertEquals(m.body, undefined);
  assertEquals(m._contentAvailable, true);
  assertEquals(m.priority, "normal");
  assertEquals(m.data?.kind, "doodle");
  assertEquals(m.data?.doodle_id, "d1");
});
for (const kind of ["voice", "call_proposal", "ritual"]) {
  Deno.test(`${kind}: delivered as normal alert`, () => {
    const n: Due = { id: "1", recipient_id: "r", tokens: ["t"], title: "Sam", body: "hi", silent: false, collapse_key: null, data: { kind } };
    const [m] = buildMessages(n);
    assertEquals(m.title, "Sam");
    assertEquals(m.body, "hi");
    assertEquals(m.priority, "high");
    assertEquals(m.sound, "default");
    assertEquals(m._contentAvailable, undefined);
    assertEquals(m.data?.kind, kind);
  });
}
Deno.test("purge deletes memories, voices and doodles prefixes", async () => {
  const tree: Record<string, { name: string; id: string | null }[]> = {
    "memories|c1": [{ name: "u", id: null }], "memories|c1/u": [{ name: "m.jpg", id: "1" }],
    "voices|c1": [{ name: "u", id: null }], "voices|c1/u": [{ name: "v.m4a", id: "2" }],
    "doodles|c1": [{ name: "u", id: null }], "doodles|c1/u": [{ name: "d.png", id: "3" }],
  };
  const removed: Record<string, string[]> = {};
  const storage: StorageLike = {
    from: (b) => ({
      list: (p) => Promise.resolve({ data: tree[`${b}|${p}`] ?? [], error: null }),
      remove: (p) => { (removed[b] ??= []).push(...p); return Promise.resolve({ error: null }); },
    }),
  };
  const deps = { env: () => "c", storage, db: { rpc: () => Promise.resolve({ data: [{ couple_id: "c1" }], error: null }) } };
  const r = await purge(new Request("http://x/", { method: "POST", headers: { Authorization: "Bearer c" } }), deps);
  assertEquals((await r.json()).files, 3);
  assertEquals(removed, { memories: ["c1/u/m.jpg"], voices: ["c1/u/v.m4a"], doodles: ["c1/u/d.png"] });
});
Deno.test("purge listAll paginates", async () => {
  const offsets: number[] = [];
  const storage: StorageLike = {
    from: () => ({
      list: (_p, o) => {
        offsets.push(o?.offset ?? 0);
        const n = (o?.offset ?? 0) === 0 ? 1000 : 5;
        return Promise.resolve({ data: Array.from({ length: n }, (_, i) => ({ name: `f${o?.offset}-${i}`, id: "x" })), error: null });
      },
      remove: () => Promise.resolve({ error: null }),
    }),
  };
  assertEquals((await listAll(storage, "doodles", "c")).length, 1005);
  assertEquals(offsets, [0, 1000]);
});
Deno.test("delete-account removes voices/ and doodles/ objects per bucket", async () => {
  const calls: [string, string[]][] = [];
  const deps = {
    env: () => undefined, getUserId: () => Promise.resolve("u1"),
    db: { rpc: () => Promise.resolve({ data: ["memories/c/u/a.jpg", "voices/c/u/v.m4a", "doodles/c/u/d.png"], error: null }) },
    removeStorage: (b: string, p: string[]) => { calls.push([b, p]); return Promise.resolve(); },
    deleteAuthUser: () => Promise.resolve(),
  };
  const r = await del(new Request("http://x/", { method: "POST", headers: { Authorization: `Bearer ${freshJwt()}` } }), deps);
  assertEquals(r.status, 200);
  assertEquals(calls, [["memories", ["c/u/a.jpg"]], ["voices", ["c/u/v.m4a"]], ["doodles", ["c/u/d.png"]]]);
});
