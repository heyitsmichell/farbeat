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

async function run(rows: unknown[], o: { sendFails?: boolean; finishFails?: boolean } = {}) {
  const calls: [string, unknown][] = [];
  const mails: Mail[] = [];
  const logs: string[] = [];
  const { log, error } = console;
  console.log = console.error = (s: string) => void logs.push(s);
  try {
    const res = await handler(req(), {
      env,
      db: {
        rpc: (fn, args) => {
          calls.push([fn, args]);
          const failed = o.finishFails && fn === "svc_finish_report_emails";
          return Promise.resolve({ data: fn === "svc_claim_report_emails" ? rows : null, error: failed ? { message: "SECRET-DB" } : null });
        },
      },
      send: (m) => {
        mails.push(m);
        return o.sendFails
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
};

Deno.test("method, secret and missing password claim nothing", async () => {
  assertEquals((await handler(req("Bearer c", "GET"), untouched)).status, 405);
  assertEquals((await handler(req("Bearer no"), untouched)).status, 401);
  const r = await handler(req(), { ...untouched, env: (k) => k === "CRON_SECRET" ? "c" : undefined });
  assertEquals([r.status, await r.json()], [503, { error: "not_configured" }]);
});

Deno.test("nothing due sends nothing", async () => {
  const r = await run([]);
  assertEquals([r.status, r.body, r.mails.length, r.calls.length], [200, { sent: 0 }, 0, 1]);
});

Deno.test("one report", async () => {
  const r = await run([row(1)]);
  assertEquals([r.status, r.body], [200, { sent: 1 }]);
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
  assertEquals(r.calls.map((c) => c[0]), ["svc_claim_report_emails"]);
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
