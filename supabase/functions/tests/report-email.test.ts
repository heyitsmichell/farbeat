import { assert, assertEquals } from "@std/assert";
import { handler, type Mail } from "../report-email/index.ts";

const env = (k: string) => ({ CRON_SECRET: "c", REPORT_EMAIL_PASSWORD: "pw pw" } as Record<string, string>)[k];
const req = (auth = "Bearer c", method = "POST") => new Request("http://x/", { method, headers: { Authorization: auth } });

const row = (n: number, over: Record<string, unknown> = {}) => ({
  id: `id-${n}`,
  kind: "letter",
  reason: "hurtful",
  created_at: "2026-12-27T06:30:00+00:00",
  reminder: false,
  open_total: 1,
  // never returned by the database; must not get into the mail even if it were
  note: "SECRET-NOTE",
  reporter_id: "SECRET-USER",
  ...over,
});

const noStorage = { from: () => ({ copy: () => Promise.reject(new Error("copied")) }) };

type Opts = { sendFails?: boolean | string; finishFails?: boolean; storage?: unknown; reportsError?: boolean; storageError?: boolean };
async function run(rows: unknown[], o: Opts = {}) {
  const calls: [string, unknown][] = [];
  const mails: Mail[] = [];
  const logs: string[] = [];
  const { log, error } = console;
  console.log = console.error = (s: string) => void logs.push(s);
  try {
    const res = await handler(req(), {
      env,
      storage: noStorage,
      db: {
        rpc: (fn, args) => {
          // the evidence step runs first and has its own tests below
          if (fn !== "svc_claim_evidence") calls.push([fn, args]);
          const failed = (o.finishFails && fn === "svc_finish_report_emails") ||
            (o.reportsError && fn === "svc_claim_report_emails") || (o.storageError && fn === "svc_claim_storage_alert");
          const data = fn === "svc_claim_report_emails" ? rows : fn === "svc_claim_storage_alert" ? (o.storage ? [o.storage] : []) : null;
          return Promise.resolve({ data: failed ? null : data, error: failed ? { message: "SECRET-DB" } : null });
        },
      },
      send: (m) => {
        mails.push(m);
        return o.sendFails === true || (typeof o.sendFails === "string" && m.subject.includes(o.sendFails))
          ? Promise.reject(Object.assign(new Error("SECRET-SMTP pw"), { code: "EAUTH" }))
          : Promise.resolve();
      },
    });
    return { status: res.status, body: await res.json(), calls, mails, logs: logs.join("\n") };
  } finally {
    Object.assign(console, { log, error });
  }
}

const untouched = {
  env,
  db: { rpc: () => { throw new Error("claimed"); } },
  send: () => Promise.reject(new Error("sent")),
  storage: noStorage,
};

Deno.test("method and secret claim nothing, a missing password sends nothing", async () => {
  assertEquals((await handler(req("Bearer c", "GET"), untouched)).status, 405);
  assertEquals((await handler(req("Bearer no"), untouched)).status, 401);
  const r = await handler(req(), { ...untouched, env: (k) => k === "CRON_SECRET" ? "c" : undefined });
  assertEquals([r.status, await r.json()], [503, { error: "not_configured" }]);
});

Deno.test("nothing due sends nothing", async () => {
  const r = await run([]);
  assertEquals([r.status, r.body, r.mails.length, r.calls.length], [200, { sent: 0, storage: null }, 0, 2]);
});

Deno.test("one report", async () => {
  const r = await run([row(1)]);
  assertEquals([r.status, r.body], [200, { sent: 1, storage: null }]);
  assertEquals(r.mails[0].subject, "Farbeat: a new report");
  for (const s of ["A letter", "Hurtful", "When: 2026-12-27 06:30 UTC", "answer before 2027-01-26 06:30 UTC", "id-1"]) {
    assert(r.mails[0].text.includes(s), s);
  }
  assert(!r.mails[0].text.includes("Still open"));
  assert(!r.mails[0].text.includes("in total"));
  assertEquals(r.calls[1], ["svc_finish_report_emails", { p_ids: ["id-1"] }]);
  assert(!/SECRET|id-1|pw/.test(r.logs), r.logs);
  assert(!r.mails[0].text.includes("SECRET"));
});

Deno.test("many: new first, then still open, with the total", async () => {
  const r = await run([
    row(1, { reminder: true, open_total: 60 }),
    row(2, { kind: "video", reason: null, open_total: 60 }),
    row(3, { kind: "person", reason: "intimate", open_total: 60 }),
  ]);
  const { subject, text } = r.mails[0];
  assertEquals(subject, "Farbeat: 2 new reports");
  assert(text.indexOf("id-2") < text.indexOf("id-3"));
  assert(text.indexOf("id-3") < text.indexOf("Still open"));
  assert(text.indexOf("Still open") < text.indexOf("id-1"));
  for (const s of ["A little video", "No reason given", "Too intimate", "Open reports in total: 60"]) assert(text.includes(s), s);
  assert(!text.includes("\u2014"));
});

Deno.test("subjects for a minor and for reminders", async () => {
  const subject = async (rows: unknown[]) => (await run(rows)).mails[0].subject;
  assertEquals(await subject([row(1), row(2, { reason: "minor", reminder: true })]), "Urgent: Farbeat report about a minor");
  assertEquals(await subject([row(1, { reminder: true })]), "Farbeat: a report is still open");
  assertEquals(await subject([1, 2, 3].map((n) => row(n, { reminder: true }))), "Farbeat: 3 reports are still open");
});

Deno.test("a failed send finishes nothing and logs only the code", async () => {
  const r = await run([row(1)], { sendFails: true });
  assertEquals(r.status, 502);
  assertEquals(r.calls.map((c) => c[0]), ["svc_claim_report_emails", "svc_claim_storage_alert"]);
  assert(r.logs.includes("EAUTH"));
  assert(!/SECRET|id-1|pw/.test(r.logs), r.logs);
});

Deno.test("a failed finish after sending is still 200", async () => {
  const r = await run([row(1)], { finishFails: true });
  assertEquals([r.status, r.mails.length], [200, 1]);
  assert(r.logs.includes("report_email_finish_failed"));
  assert(!r.logs.includes("SECRET"));
});

Deno.test("unknown kind or reason does not crash", async () => {
  const r = await run([row(1, { kind: "song", reason: "new-reason" })]);
  assertEquals(r.status, 200);
  assert(r.mails[0].text.includes("Something new"));
});

const alert = (a: string) => ({ alert: a, used_mb: 912, pause_mb: 900 });

Deno.test("the storage warning", async () => {
  const r = await run([], { storage: { alert: "warning", used_mb: 712, pause_mb: 900 } });
  assertEquals([r.status, r.body], [200, { sent: 0, storage: "warning" }]);
  assertEquals(r.mails, [{
    subject: "Farbeat: file storage is filling up",
    text: "Farbeat uses 712 MB of the 1,024 MB in the free Supabase plan. At 900 MB, sending videos pauses by itself. Everything else keeps working. To make room, upgrade the plan, or wait until old videos are cleaned up.",
  }]);
  assertEquals(r.calls[2], ["svc_finish_storage_alert", { p_alert: "warning" }]);
});

Deno.test("the storage pause, together with a report", async () => {
  const r = await run([row(1)], { storage: alert("paused") });
  assertEquals([r.status, r.body], [200, { sent: 1, storage: "paused" }]);
  assertEquals(r.mails[1], {
    subject: "Farbeat: sending videos is paused",
    text: "Farbeat uses 912 MB of the 1,024 MB in the free Supabase plan, so sending videos is paused. People can still watch the videos they have. Sending starts again by itself when there is room, or after you upgrade the plan and raise the limits in private.storage_watch.",
  });
});

Deno.test("one part failing does not stop the other", async () => {
  const noReport = await run([row(1)], { storage: alert("paused"), sendFails: "report" });
  assertEquals([noReport.status, noReport.body], [502, { sent: 0, storage: "paused" }]);
  assert(!noReport.calls.some((c) => c[0] === "svc_finish_report_emails"));
  const noStorage = await run([row(1)], { storage: alert("paused"), sendFails: "videos" });
  assertEquals([noStorage.status, noStorage.body], [502, { sent: 1, storage: null }]);
  assert(!noStorage.calls.some((c) => c[0] === "svc_finish_storage_alert"));
  assert(!/SECRET|pw/.test(noStorage.logs), noStorage.logs);
  const noClaim = await run([row(1)], { storage: alert("warning"), reportsError: true });
  assertEquals([noClaim.status, noClaim.body], [500, { sent: 0, storage: "warning" }]);
  const noAlert = await run([row(1)], { storageError: true });
  assertEquals([noAlert.status, noAlert.body], [500, { sent: 1, storage: null }]);
});

type Claimed = { id: string; bucket: string; object_path: string };
const claim = (n: number): Claimed => ({ id: `rep-${n}`, bucket: "memories", object_path: `SECRETCOUPLE/SECRETUSER/file-${n}.jpg` });

async function keep(
  claims: Claimed[],
  o: { copy?: Record<string, unknown>; noPassword?: boolean; claimFails?: "error" | "throw"; finishFails?: boolean; rows?: unknown[] } = {},
) {
  const order: string[] = [];
  const copies: unknown[] = [];
  const finished: unknown[] = [];
  const mails: Mail[] = [];
  const logs: string[] = [];
  const { log, error } = console;
  console.log = console.error = (s: string) => void logs.push(s);
  try {
    const res = await handler(req(), {
      env: (k) => o.noPassword && k === "REPORT_EMAIL_PASSWORD" ? undefined : env(k),
      db: {
        rpc: (fn, args) => {
          order.push(fn);
          if (fn === "svc_claim_evidence") {
            if (o.claimFails === "throw") return Promise.reject(new Error("SECRET-DB"));
            return Promise.resolve(o.claimFails ? { data: null, error: { message: "SECRET-DB" } } : { data: claims, error: null });
          }
          if (fn === "svc_finish_evidence") {
            finished.push(args);
            return Promise.resolve({ data: null, error: o.finishFails ? { message: "SECRET-DB" } : null });
          }
          return Promise.resolve({ data: fn === "svc_claim_report_emails" ? o.rows ?? [] : [], error: null });
        },
      },
      storage: {
        from: (bucket) => ({
          copy: (from, to, opts) => {
            copies.push([bucket, from, to, opts.destinationBucket]);
            const e = o.copy?.[to];
            return e instanceof Error ? Promise.reject(e) : Promise.resolve({ error: e ?? null });
          },
        }),
      },
      send: (m) => (order.push("send"), mails.push(m), Promise.resolve()),
    });
    return { status: res.status, body: await res.json(), order, copies, finished, mails, logs: logs.join("\n") };
  } finally {
    Object.assign(console, { log, error });
  }
}

Deno.test("evidence: copied and finished before any email", async () => {
  const r = await keep([claim(1)], { rows: [row(1)] });
  assertEquals(r.copies, [["memories", "SECRETCOUPLE/SECRETUSER/file-1.jpg", "rep-1/file-1.jpg", "evidence"]]);
  assertEquals(r.finished, [{ p_id: "rep-1", p_path: "rep-1/file-1.jpg" }]);
  assertEquals([r.status, r.body], [200, { sent: 1, storage: null, kept: 1 }]);
  assert(r.order.indexOf("svc_finish_evidence") < r.order.indexOf("send"));
  assert(r.mails[0].text.includes("bucket evidence, in the folder named after the report id"));
  assert(!/SECRET|file-1|rep-1/.test(r.logs), r.logs);
});

Deno.test("evidence: kept without an email password", async () => {
  const r = await keep([claim(1)], { noPassword: true });
  assertEquals([r.status, r.body, r.mails.length], [503, { error: "not_configured" }, 0]);
  assertEquals(r.finished.length, 1);
});

Deno.test("evidence: one failing copy stops neither the others nor the emails; already there counts", async () => {
  const r = await keep([claim(1), claim(2), claim(3), claim(4)], {
    rows: [row(1)],
    copy: {
      "rep-1/file-1.jpg": { message: "SECRET-PATH not found", statusCode: "404" },
      "rep-2/file-2.jpg": new Error("SECRET-THROWN"),
      "rep-3/file-3.jpg": { message: "The resource already exists", statusCode: "409" },
    },
  });
  assertEquals(r.finished, [{ p_id: "rep-3", p_path: "rep-3/file-3.jpg" }, { p_id: "rep-4", p_path: "rep-4/file-4.jpg" }]);
  assertEquals([r.status, r.body], [200, { sent: 1, storage: null, kept: 2 }]);
  assert(r.logs.includes("evidence_copy_failed"));
  assert(!/SECRET|file-\d|rep-\d/.test(r.logs), r.logs);
});

Deno.test("evidence: a failed claim or finish does not change the emails", async () => {
  for (const claimFails of ["error", "throw"] as const) {
    const r = await keep([claim(1)], { claimFails, rows: [row(1)] });
    assertEquals([r.status, r.body, r.copies.length], [200, { sent: 1, storage: null }, 0]);
    assert(!r.logs.includes("SECRET"), r.logs);
  }
  const r = await keep([claim(1)], { finishFails: true, rows: [row(1)] });
  assertEquals([r.status, r.body], [200, { sent: 1, storage: null }]);
  assert(r.logs.includes("evidence_copy_failed"));
});
