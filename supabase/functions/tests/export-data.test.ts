import { assert, assertEquals } from "@std/assert";
import { collect, type ExportDeps, handler, PAGE, ROW_CAP } from "../export-data/index.ts";

const mk = (a: string, method = "POST") => new Request("http://x/", { method, headers: { Authorization: a } });
function mkDeps(over: Partial<ExportDeps> = {}) {
  const st = { uploaded: [] as [string, string][], ready: null as null | string[], failed: false, requested: 0, queried: [] as string[] };
  const deps: ExportDeps = {
    getUserId: (j) => Promise.resolve(j === "bad" ? null : "u1"),
    findPending: () => Promise.resolve(null),
    requestExport: () => {
      st.requested++;
      return Promise.resolve({ id: "e1", status: "pending" });
    },
    page: (t, c, uid, from) => {
      st.queried.push(`${t}.${c}=${uid}`);
      return Promise.resolve(from === 0 ? [{ id: "x1", storage_path: "c/u1/a.jpg" }] : []);
    },
    letterBodies: () => Promise.resolve([]),
    upload: (p, b) => {
      st.uploaded.push([p, b]);
      return Promise.resolve();
    },
    sign: (b, p) => Promise.resolve(`https://signed/${b}/${p}`),
    markReady: (id, p, _r, e) => {
      st.ready = [id, p, e];
      return Promise.resolve();
    },
    markFailed: () => {
      st.failed = true;
      return Promise.resolve();
    },
    now: () => Date.UTC(2026, 10, 30, 12),
    ...over,
  };
  return { deps, st };
}

Deno.test("export-data: auth and method", async () => {
  const { deps } = mkDeps();
  assertEquals((await handler(mk("Bearer bad"), deps)).status, 401);
  assertEquals((await handler(mk(""), deps)).status, 401);
  assertEquals((await handler(mk("Bearer t", "GET"), deps)).status, 405);
  assertEquals((await handler(mk("", "OPTIONS"), deps)).status, 204);
});

Deno.test("export-data: only the caller's rows, 7-day link", async () => {
  const { deps, st } = mkDeps();
  const r = await handler(mk("Bearer t"), deps);
  assertEquals(r.status, 200);
  const b = await r.json();
  assertEquals(b.status, "ready");
  assert(b.url.includes("exports/u1/farbeat-export-2026-11-30.json"));
  assertEquals(b.expires_at, "2026-12-07T12:00:00.000Z");
  assertEquals(st.requested, 1);
  assert(st.queried.every((q) => q.endsWith("=u1")));
  assert(st.queried.includes("letters.author_id=u1") && st.queried.includes("morning_voices.sender_id=u1"));
  for (const q of ["visits.created_by", "visit_items.created_by", "visit_funds.created_by", "visit_fund_entries.user_id"]) {
    assert(st.queried.includes(`${q}=u1`), q);
  }
  const file = JSON.parse(st.uploaded[0][1]);
  assertEquals(file.user_id, "u1");
  assertEquals(file.memories[0].signed_url, "https://signed/memories/c/u1/a.jpg");
  assertEquals(st.ready?.[0], "e1");
});

Deno.test("export-data: reuses pending, maps rate limit, marks failure", async () => {
  const a = mkDeps({ findPending: () => Promise.resolve({ id: "p9", status: "pending" }) });
  await handler(mk("Bearer t"), a.deps);
  assertEquals(a.st.requested, 0);
  assertEquals(a.st.ready?.[0], "p9");
  const b = mkDeps({ requestExport: () => Promise.reject(new Error("EXPORT_RATE_LIMITED")) });
  assertEquals((await handler(mk("Bearer t"), b.deps)).status, 429);
  const c = mkDeps({ upload: () => Promise.reject(new Error("boom")) });
  assertEquals((await handler(mk("Bearer t"), c.deps)).status, 500);
  assert(c.st.failed);
});

Deno.test("export-data: collect caps rows and notes truncation", async () => {
  const { deps } = mkDeps({ page: () => Promise.resolve(Array.from({ length: PAGE }, (_, i) => ({ id: i }))) });
  const r = await collect(deps, "taps", "sender_id", "u1");
  assertEquals(r.rows.length, ROW_CAP);
  assert(r.truncated);
});

Deno.test("export-data: collect stops before exceeding its serialized byte budget", async () => {
  const { deps } = mkDeps({
    page: (_table, _col, _uid, from) => Promise.resolve(from === 0 ? [{ id: "small" }, { id: "x".repeat(100) }] : []),
  });
  const r = await collect(deps, "doodles", "sender_id", "u1", 50);
  assertEquals(r.rows, [{ id: "small" }]);
  assert(r.truncated);
  assert(r.bytes <= 50);
});

Deno.test("export-data: byte-budget truncation is reported in the export", async () => {
  const { deps, st } = mkDeps({
    byteBudget: 4096,
    page: (table, _col, _uid, from) => Promise.resolve(table === "doodles" && from === 0 ? [{ id: "d1", drawing: "x".repeat(8000) }] : []),
  });
  const response = await handler(mk("Bearer t"), deps);
  assertEquals(response.status, 200);
  const result = await response.json();
  const exported = JSON.parse(st.uploaded[0][1]);
  assert(result.truncated.includes("doodles"));
  assert(exported.truncated_tables.includes("doodles"));
  assert(new TextEncoder().encode(st.uploaded[0][1]).byteLength <= 4096);
});

Deno.test("export-data: visit funds hide the target while percent only, and never export who hid it", async () => {
  const { deps, st } = mkDeps({
    page: (table, _col, _uid, from) =>
      Promise.resolve(
        table === "visit_funds" && from === 0
          ? [{ id: "f1", target_minor: 5000, percent_only_by: "u2" }, { id: "f2", target_minor: 700, percent_only_by: null }]
          : [],
      ),
  });
  assertEquals((await handler(mk("Bearer t"), deps)).status, 200);
  assertEquals(JSON.parse(st.uploaded[0][1]).visit_funds, [
    { id: "f1", target_minor: null, percent_only: true },
    { id: "f2", target_minor: 700, percent_only: false },
  ]);
  assert(!st.uploaded[0][1].includes("percent_only_by"));
});
