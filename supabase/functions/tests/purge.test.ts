import { assertEquals } from "@std/assert";
import { chunk } from "../notify-dispatch/index.ts";
import { handler as purge, type StorageLike, listAll } from "../purge-archived/index.ts";

const req = (auth: string) => new Request("http://x/", { method: "POST", headers: { Authorization: auth } });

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
  assertEquals((await r.json()).files, 4); // one per bucket
  assertEquals(removed.length, 4);
});

Deno.test("purge removes ended videos, and a failure is only counted", async () => {
  const removed: string[] = [];
  let fail = false;
  const storage: StorageLike = {
    from: (b) => ({
      list: () => Promise.resolve({ data: [], error: null }),
      remove: (p) => { if (!fail) removed.push(...p.map((x) => `${b}/${x}`)); return Promise.resolve({ error: fail ? "no" : null }); },
    }),
  };
  const deps = { env: () => "c", storage, db: { rpc: (f: string) => Promise.resolve({ data: f === "svc_dead_videos" ? ["c1/u/a.mp4", "c1/u/b.mov"] : [], error: null }) } };
  const go = async () => (await purge(req("Bearer c"), deps)).json();
  assertEquals(await go(), { couples: 0, files: 2, failures: 0, orphans: 0 });
  assertEquals(removed, ["videos/c1/u/a.mp4", "videos/c1/u/b.mov"]);
  fail = true;
  assertEquals((await go()).failures, 1);
});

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
