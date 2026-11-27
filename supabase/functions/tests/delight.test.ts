import { assertEquals, assertNotEquals } from "@std/assert";
import { handler as widget, sha256Hex } from "../widget-action/index.ts";
import { handler as weather } from "../weather-refresh/index.ts";
import { mapWeatherCode } from "../_shared/weather.ts";

const TOKEN = "ab".repeat(32);
const CID = "123e4567-e89b-42d3-a456-426614174000";
const wreq = (auth: string | undefined, body: unknown) =>
  new Request("http://x/", {
    method: "POST",
    headers: auth ? { Authorization: auth } : {},
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
const mkDb = (res: { data?: unknown; error?: { message: string } | null }, calls: unknown[][] = []) => ({
  rpc: (fn: string, args: unknown) => { calls.push([fn, args]); return Promise.resolve({ data: res.data ?? null, error: res.error ?? null }); },
});

Deno.test("widget-action: missing/malformed token -> 401", async () => {
  const db = mkDb({});
  const ok = { action: "tap", client_id: CID };
  assertEquals((await widget(wreq(undefined, ok), { db })).status, 401);
  assertEquals((await widget(wreq("Bearer short", ok), { db })).status, 401);
  assertEquals((await widget(wreq("Bearer " + "zz".repeat(32), ok), { db })).status, 401);
});
Deno.test("widget-action: bad body -> 400", async () => {
  const db = mkDb({});
  const a = `Bearer ${TOKEN}`;
  assertEquals((await widget(wreq(a, "nope"), { db })).status, 400);
  assertEquals((await widget(wreq(a, { action: "x", client_id: CID }), { db })).status, 400);
  assertEquals((await widget(wreq(a, { action: "tap", client_id: "1" }), { db })).status, 400);
});
Deno.test("widget-action: passes hash not token; success 200", async () => {
  const calls: unknown[][] = [];
  const r = await widget(wreq(`Bearer ${TOKEN}`, { action: "tuck_in", client_id: CID }), { db: mkDb({ data: { today_count: 3 } }, calls) });
  assertEquals(r.status, 200);
  assertEquals(await r.json(), { today_count: 3 });
  const args = calls[0][1] as Record<string, string>;
  assertEquals(args.p_token_hash, await sha256Hex(TOKEN));
  assertNotEquals(args.p_token_hash, TOKEN);
  assertEquals([args.p_action, args.p_client_id], ["tuck_in", CID]);
});
Deno.test("widget-action: error mapping", async () => {
  const map: [string, number][] = [["INVALID_TOKEN", 401], ["RATE_LIMITED", 429], ["PARTNER_NOT_SLEEPING", 409], ["ALREADY_TUCKED_IN", 409], ["boom", 500]];
  for (const [msg, st] of map) {
    const r = await widget(wreq(`Bearer ${TOKEN}`, { action: "tap", client_id: CID }), { db: mkDb({ error: { message: msg } }) });
    assertEquals(r.status, st, msg);
  }
});

Deno.test("mapWeatherCode table", () => {
  const t: [number, string][] = [[0, "clear"], [2, "cloudy"], [3, "cloudy"], [45, "fog"], [48, "fog"], [51, "rain"], [67, "rain"], [80, "rain"], [82, "rain"], [71, "snow"], [77, "snow"], [85, "snow"], [86, "snow"], [95, "storm"], [99, "storm"]];
  for (const [c, e] of t) assertEquals(mapWeatherCode(c), e, String(c));
});

const wxReq = (a?: string) => new Request("http://x/", { method: "POST", headers: a ? { Authorization: a } : {} });
const env = (k: string) => ({ CRON_SECRET: "c" })[k];
const wxDb = (targets: unknown[], calls: unknown[][]) => ({
  rpc: (fn: string, args: unknown) => {
    calls.push([fn, args]);
    return Promise.resolve({ data: fn === "svc_weather_targets" ? targets : null, error: null });
  },
});
Deno.test("weather-refresh: auth", async () => {
  const deps = { env, db: wxDb([], []) };
  assertEquals((await weather(wxReq(), deps)).status, 401);
  assertEquals((await weather(wxReq("Bearer bad"), deps)).status, 401);
});
Deno.test("weather-refresh: dedupes identical coords", async () => {
  const calls: unknown[][] = [];
  const urls: string[] = [];
  const targets = [{ user_id: "a", lat: 35.7, lon: 139.7 }, { user_id: "b", lat: 35.7, lon: 139.7 }, { user_id: "c", lat: 1.3, lon: 103.8 }];
  const fetch = (u: string) => { urls.push(u); return Promise.resolve(new Response(JSON.stringify({ current: { temperature_2m: 12.5, weather_code: 61, is_day: 1 } }))); };
  const r = await weather(wxReq("Bearer c"), { env, db: wxDb(targets, calls), fetch });
  assertEquals(await r.json(), { updated: 3, failed: 0 });
  assertEquals(urls.length, 2);
  const ups = calls.filter((c) => c[0] === "svc_upsert_weather");
  assertEquals(ups.length, 3);
  assertEquals((ups[0][1] as Record<string, unknown>).p_condition, "rain");
});
Deno.test("weather-refresh: partial failure", async () => {
  const targets = [{ user_id: "a", lat: 1, lon: 1 }, { user_id: "b", lat: 1, lon: 1 }, { user_id: "c", lat: 2, lon: 2 }];
  const fetch = (u: string) => Promise.resolve(u.includes("latitude=1&") ? new Response("x", { status: 500 }) : new Response(JSON.stringify({ current: { temperature_2m: 5, weather_code: 0, is_day: 0 } })));
  const r = await weather(wxReq("Bearer c"), { env, db: wxDb(targets, []), fetch });
  assertEquals(await r.json(), { updated: 1, failed: 2 });
});
