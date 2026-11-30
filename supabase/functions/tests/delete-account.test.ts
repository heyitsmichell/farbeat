import { assert, assertEquals } from "@std/assert";
import { handler as del, groupByBucket } from "../delete-account/index.ts";

const req = (auth: string) => new Request("http://x/", { method: "POST", headers: { Authorization: auth } });
const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
const jwt = (amr?: unknown) => `${b64({ alg: "none" })}.${b64(amr === undefined ? {} : { amr })}.x`;
const NOW = 1_800_000_000_000;
const nowSec = NOW / 1000;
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
const freshJwt = () => {
  const b = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, "");
  return `${b({ alg: "none" })}.${b({ amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }] })}.x`;
};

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
