import { assert, assertEquals } from "@std/assert";
import { handler as dispatch, buildMessages, chunk, type Due } from "../notify-dispatch/index.ts";

const req = (auth: string) => new Request("http://x/", { method: "POST", headers: { Authorization: auth } });
function dueRow(id: string, tokens: string[]) {
  return { id, recipient_id: "r", tokens, title: "t", body: "b", data: {}, silent: false, collapse_key: null };
}
const base: Due = { id: "n1", recipient_id: "r", tokens: ["ExponentPushToken[a]", "ExponentPushToken[b]"], title: "Hi", body: "There", data: { k: 1 }, silent: false, collapse_key: "vibe" };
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
