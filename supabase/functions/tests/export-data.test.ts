import { assert, assertEquals } from "@std/assert";
import { collect, type ExportDeps, handler, LOOKUPS, PAGE, pageFrom, ROW_CAP, SOURCES, sortColumns } from "../export-data/index.ts";

const mk = (a: string, method = "POST") => new Request("http://x/", { method, headers: { Authorization: a } });
function mkDeps(over: Partial<ExportDeps> = {}) {
  const st = { uploaded: [] as [string, string][], ready: null as null | string[], failed: false, requested: 0, queried: [] as string[], removed: [] as string[] };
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
    safety: () => Promise.resolve({ blocks: [], reports: [] }),
    upload: (p, b) => {
      st.uploaded.push([p, b]);
      return Promise.resolve();
    },
    sign: (b, p) => Promise.resolve(`https://signed/${b}/${p}`),
    claim: () => Promise.resolve(true),
    finish: (id, p, _r, e) => {
      st.ready = [id, p, e];
      return Promise.resolve(true);
    },
    removeFile: (p) => {
      st.removed.push(p);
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
  assert(b.url.includes("exports/u1/farbeat-export-2026-11-30-e1.json"));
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

Deno.test("export-data: videos get a link, never what the partner did with them", async () => {
  const { deps, st } = mkDeps({
    page: (t, _c, _u, from) => Promise.resolve(from > 0 ? [] : t === "videos"
      ? [{ id: "v1", storage_path: "c/u1/v.mp4", note: "mine", watched_at: "2026-12-24", hearted_at: "2026-12-24", answer: "theirs", removed_at: null, gone_at: null },
        { id: "v2", storage_path: "c/u1/w.mp4", gone_at: "2026-12-24" }] : []),
  });
  assertEquals((await handler(mk("Bearer t"), deps)).status, 200);
  const [a, b] = JSON.parse(st.uploaded[0][1]).videos;
  assertEquals(a, { id: "v1", storage_path: "c/u1/v.mp4", note: "mine", gone_at: null, signed_url: "https://signed/videos/c/u1/v.mp4" });
  assertEquals(b.signed_url, undefined);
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

Deno.test("export-data: date nights are title and times only, wishes only from the vault", async () => {
  const asked: string[] = [];
  const { deps, st } = mkDeps({
    page: (table, col, id, from, _to, only) => {
      asked.push(`${table}.${col}=${id}${only ? `&${only[0]}=${only[1]}` : ""}`);
      if (from !== 0) return Promise.resolve([]);
      if (table === "couple_members") {
        return Promise.resolve([{ couple_id: "old", left_at: "2026-01-01" }, { couple_id: "c1", left_at: null }]);
      }
      if (table === "date_sessions") {
        return Promise.resolve([{
          id: "s1",
          title: "Question night",
          started_at: "t1",
          ready: { u2: "t" },
          steps: [{ title: "secret step" }],
          step_by: "u2",
        }]);
      }
      return Promise.resolve([]);
    },
  });
  assertEquals((await handler(mk("Bearer t"), deps)).status, 200);
  assert(asked.includes("date_kit_likes.user_id=u1"));
  assert(asked.includes("date_kits.created_by=u1"));
  assert(asked.includes("vault_items.created_by=u1&kind=bucket"));
  assert(asked.includes("date_sessions.couple_id=c1"));
  assert(!asked.some((q) => q.startsWith("date_prep")));
  assertEquals(JSON.parse(st.uploaded[0][1]).date_nights, [
    { title: "Question night", planned_at: null, started_at: "t1", finished_at: null, cancelled_at: null, created_at: null },
  ]);
  assert(!st.uploaded[0][1].includes("u2"));
});

Deno.test("export-data: the caller's own blocks and reports are in the file", async () => {
  const asked: string[] = [];
  const own = {
    blocks: [{ created_at: "t1", blocked_name: "Sam" }],
    reports: [{ created_at: "t2", kind: "person", reason: "other", note: "my words" }],
  };
  const { deps, st } = mkDeps({ safety: (uid) => (asked.push(uid), Promise.resolve(own)) });
  assertEquals((await handler(mk("Bearer t"), deps)).status, 200);
  assertEquals(asked, ["u1"]);
  const file = JSON.parse(st.uploaded[0][1]);
  assertEquals(file.blocks, own.blocks);
  assertEquals(file.reports, own.reports);
});

Deno.test("export-data: every table sorts by a column it has, with a tie-breaker", async () => {
  assertEquals(sortColumns("focus_sessions"), ["started_at", "id"]);
  assertEquals(sortColumns("taps"), ["created_at", "id"]);
  assertEquals(sortColumns("profiles"), ["id"]);
  assertEquals(sortColumns("user_prefs"), ["user_id"]);
  assertEquals(sortColumns("date_kit_likes"), ["updated_at", "kit_id", "couple_id"]);
  assertEquals(sortColumns("couple_members"), ["joined_at", "couple_id"]);
  assertEquals(sortColumns("date_sessions"), ["created_at", "id"]);
  const calls: string[] = [];
  const q = {
    select: () => q,
    eq: (c: string, v: string) => (calls.push(`eq ${c}=${v}`), q),
    order: (c: string) => (calls.push(`order ${c}`), q),
    range: (a: number, b: number) => (calls.push(`range ${a}-${b}`), Promise.resolve({ data: [{ id: "f" }], error: null })),
  };
  const page = pageFrom({ from: (t: string) => (calls.push(`from ${t}`), q) });
  assertEquals(await page("focus_sessions", "user_id", "u1", 0, 9), [{ id: "f" }]);
  assertEquals(calls, ["from focus_sessions", "eq user_id=u1", "order started_at", "order id", "range 0-9"]);
});

Deno.test("export-data: the pgTAP column list matches the sources", async () => {
  const sql = await Deno.readTextFile(new URL("../../tests/43_export_sources.test.sql", import.meta.url));
  const listed = [...sql.matchAll(/^\s*\('(\w+)','(\w+)','\{([\w,]*)\}','(\w*)'\)[,;]\r?$/gm)]
    .map((m) => `${m[1]} ${m[2]} ${m[3]} ${m[4]}`);
  const used = [...SOURCES, ...LOOKUPS].map((s) =>
    `${s.table} ${s.col} ${sortColumns(s.table).join(",")} ${"only" in s ? (s as { only?: string[] }).only?.[0] ?? "" : ""}`
  );
  assertEquals(listed.sort(), used.sort());
});

Deno.test("export-data: claims before reading anything; not claimed is 429 and leaves the row", async () => {
  const order: string[] = [];
  const a = mkDeps({ claim: (id) => (order.push(`claim ${id}`), Promise.resolve(true)), page: () => (order.push("read"), Promise.resolve([])) });
  await handler(mk("Bearer t"), a.deps);
  assertEquals(order[0], "claim e1");
  const b = mkDeps({ claim: () => Promise.resolve(false) });
  const r = await handler(mk("Bearer t"), b.deps);
  assertEquals([r.status, await r.json()], [429, { error: "EXPORT_RATE_LIMITED" }]);
  assertEquals([b.st.queried.length, b.st.uploaded.length, b.st.failed, b.st.ready], [0, 0, false, null]);
  const c = mkDeps({ claim: () => Promise.reject(new Error("boom")) });
  assertEquals((await handler(mk("Bearer t"), c.deps)).status, 500);
  assertEquals([c.st.queried.length, c.st.failed], [0, false]);
});

Deno.test("export-data: cancelled meanwhile removes the file and answers 409", async () => {
  for (const removeFails of [false, true]) {
    const removed: string[] = [];
    const a = mkDeps({
      finish: () => Promise.resolve(false),
      removeFile: (p) => (removed.push(p), removeFails ? Promise.reject(new Error("x")) : Promise.resolve()),
    });
    const r = await handler(mk("Bearer t"), a.deps);
    assertEquals([r.status, await r.json()], [409, { error: "EXPORT_CANCELLED" }]);
    assertEquals(removed, ["u1/farbeat-export-2026-11-30-e1.json"]);
    assertEquals(a.st.failed, false);
  }
  const b = mkDeps({ finish: () => Promise.reject(new Error("db")) });
  assertEquals((await handler(mk("Bearer t"), b.deps)).status, 500);
  assert(b.st.failed);
});

Deno.test("export-data: a Remember us? game keeps only the caller's picks", async () => {
  const result = { correct: [0], scores: { u1: 3, u2: 4 }, both_right: 2, picks: { u1: [0, 1], u2: [2, 3] } };
  const { deps, st } = mkDeps({
    page: (t, _c, _u, from) =>
      Promise.resolve(t === "games" && from === 0
        ? [{ id: "g1", kind: "remember", state: { answered: ["u1", "u2"] }, result }, { id: "g2", kind: "story", result: { lines: 3 } }, { id: "g3", result: null }]
        : []),
  });
  assertEquals((await handler(mk("Bearer t"), deps)).status, 200);
  const [a, b, c] = JSON.parse(st.uploaded[0][1]).games;
  assertEquals(a.result, { ...result, picks: { u1: [0, 1] } });
  assertEquals(b.result, { lines: 3 });
  assertEquals(c.result, null);
});

Deno.test("export-data: a cancelled first run removes only its own file, not the second run's of the same day", async () => {
  const files = new Set<string>();
  let release!: () => void;
  const held = new Promise<void>((r) => release = r);
  let reached!: () => void;
  const firstUploaded = new Promise<void>((r) => reached = r);
  const run = (id: string, cancelled: boolean) =>
    mkDeps({
      requestExport: () => Promise.resolve({ id, status: "pending" }),
      upload: (p) => (files.add(p), Promise.resolve()),
      finish: async () => {
        if (!cancelled) return true;
        reached();
        await held;
        return false;
      },
      removeFile: (p) => (files.delete(p), Promise.resolve()),
    }).deps;
  const first = handler(mk("Bearer t"), run("aaaaaaaa-1", true));
  await firstUploaded;
  assertEquals((await handler(mk("Bearer t"), run("bbbbbbbb-2", false))).status, 200);
  release();
  assertEquals((await first).status, 409);
  assertEquals([...files], ["u1/farbeat-export-2026-11-30-bbbbbbbb.json"]);
});
