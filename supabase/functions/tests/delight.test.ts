import { assertEquals, assertNotEquals } from "@std/assert";
import { handler as widget, sha256Hex } from "../widget-action/index.ts";
import { handler as weather } from "../weather-refresh/index.ts";
import { mapSymbol, weatherNow } from "../_shared/weather.ts";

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

Deno.test("mapSymbol: all 41 MET codes", () => {
  const codes: Record<string, string> = {
    clear: "clearsky fair",
    cloudy: "cloudy partlycloudy",
    fog: "fog",
    rain: "lightrain rain heavyrain lightrainshowers rainshowers heavyrainshowers",
    snow: "lightsleet sleet heavysleet lightsnow snow heavysnow lightsleetshowers sleetshowers heavysleetshowers " +
      "lightsnowshowers snowshowers heavysnowshowers",
    storm: "lightrainandthunder rainandthunder heavyrainandthunder lightsleetandthunder sleetandthunder " +
      "heavysleetandthunder lightsnowandthunder snowandthunder heavysnowandthunder lightrainshowersandthunder " +
      "rainshowersandthunder heavyrainshowersandthunder lightssleetshowersandthunder sleetshowersandthunder " +
      "heavysleetshowersandthunder lightssnowshowersandthunder snowshowersandthunder heavysnowshowersandthunder",
  };
  let n = 0;
  for (const [condition, list] of Object.entries(codes)) {
    for (const code of list.split(" ")) {
      n++;
      for (const suffix of ["", "_day", "_night", "_polartwilight"]) {
        assertEquals(mapSymbol(code + suffix), condition, code + suffix);
      }
    }
  }
  assertEquals(n, 41);
  assertEquals(mapSymbol("volcano"), "cloudy");
  assertEquals(mapSymbol(null), "cloudy");
});

const wxReq = (a?: string) => new Request("http://x/", { method: "POST", headers: a ? { Authorization: a } : {} });
const env = (k: string) => ({ CRON_SECRET: "c" })[k];
const NOW = Date.parse("2026-12-27T12:00:00Z");
const HOUR = 3_600_000;
const iso = (hours: number) => new Date(NOW + hours * HOUR).toISOString();
const step = (hours: number, c = 5, s: string | null = "rain") => ({ t: iso(hours), c, s });
const cached = (lat: number, o: Record<string, unknown> = {}) => ({
  lat,
  lon: lat,
  steps: [step(-1, 7, "fog")],
  last_modified: "Sun, 27 Dec 2026 08:00:00 GMT",
  next_fetch_at: iso(-1),
  ...o,
});
const users = (...lats: number[]) => lats.map((lat, i) => ({ user_id: `u${i}`, lat, lon: lat }));
const wxDb = (targets: unknown[], calls: unknown[][], cache: unknown[] = [], fail: string[] = []) => ({
  rpc: (fn: string, args: unknown) => {
    calls.push([fn, args]);
    const data = fn === "svc_weather_targets" ? targets : fn === "svc_weather_cache" ? cache : null;
    const user = (args as { p_user_id?: string }).p_user_id;
    const bad = fail.includes(fn) || (user !== undefined && fail.includes(user));
    return Promise.resolve({ data, error: bad ? { message: "no" } : null });
  },
});
const argsOf = (calls: unknown[][], fn: string) =>
  calls.filter((c) => c[0] === fn).map((c) => c[1] as Record<string, unknown>);
const forecast = (symbol = "heavyrain", temp = 12.5) => ({
  properties: {
    timeseries: [0, 1, 40].map((h) => ({
      time: iso(h),
      data: { instant: { details: { air_temperature: temp + h } }, next_1_hours: { summary: { symbol_code: symbol } } },
    })),
  },
});
const ok = (status = 200, headers: Record<string, string> = {}, body: unknown = forecast()) =>
  new Response(JSON.stringify(body), { status, headers });

/** Runs the function with a fake fetch. Nothing here may reach the real service. */
async function run(
  targets: unknown[],
  reply: (u: string) => Response | Promise<Response>,
  o: { cache?: unknown[]; fail?: string[]; concurrency?: number } = {},
) {
  const calls: unknown[][] = [], urls: string[] = [], inits: RequestInit[] = [], pauses: number[] = [];
  const r = await weather(wxReq("Bearer c"), {
    env,
    db: wxDb(targets, calls, o.cache, o.fail),
    fetch: async (u: string, i?: RequestInit) => {
      urls.push(u);
      calls.push(["fetch", u]);
      inits.push(i!);
      return await reply(u);
    },
    concurrency: o.concurrency,
    now: () => NOW,
    sleep: (ms) => Promise.resolve(pauses.push(ms)),
  });
  return { status: r.status, body: await r.json(), calls, urls, inits, pauses };
}

Deno.test("weather-refresh: auth", async () => {
  const deps = { env, db: wxDb([], []) };
  assertEquals((await weather(wxReq(), deps)).status, 401);
  assertEquals((await weather(wxReq("Bearer bad"), deps)).status, 401);
});
Deno.test("weather-refresh: same cell asked once, with User-Agent, then cleaned", async () => {
  const targets = [{ user_id: "a", lat: 35.7, lon: 139.7 }, { user_id: "b", lat: 35.7, lon: 139.7 }, { user_id: "c", lat: 1.3, lon: 103.8 }];
  const r = await run(targets, () => ok(200, { "last-modified": "Sun, 27 Dec 2026 11:00:00 GMT", expires: new Date(NOW + HOUR).toUTCString() }));
  assertEquals(r.body, { updated: 3, failed: 0, fetched: 2 });
  assertEquals(r.urls[0], "https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=35.7&lon=139.7");
  assertEquals(r.urls.length, 2);
  const headers = r.inits[0].headers as Record<string, string>;
  assertEquals(headers, { "User-Agent": "Farbeat/1.0 https://farbeat.farbeat-app.workers.dev" });
  assertEquals(argsOf(r.calls, "svc_upsert_weather")[0], { p_user_id: "a", p_condition: "rain", p_temp_c: 12.5 });
  const put = argsOf(r.calls, "svc_put_weather_cache")[0];
  assertEquals(put.p_steps, [step(0, 12.5, "heavyrain"), step(1, 13.5, "heavyrain")]); // 40 h ahead is dropped
  assertEquals(put.p_last_modified, "Sun, 27 Dec 2026 11:00:00 GMT");
  assertEquals(put.p_next_fetch_at, iso(3)); // Expires is sooner than 3 hours
  assertEquals(r.calls.at(-1)![0], "svc_clean_weather_cache");
  assertEquals(r.pauses, [200]);
});
Deno.test("weather-refresh: a later Expires wins", async () => {
  const r = await run(users(1), () => ok(200, { expires: new Date(NOW + 5 * HOUR).toUTCString() }));
  assertEquals(argsOf(r.calls, "svc_put_weather_cache")[0].p_next_fetch_at, iso(5));
});
Deno.test("weather-refresh: no request before next_fetch_at", async () => {
  const r = await run(users(1), () => ok(), { cache: [cached(1, { next_fetch_at: iso(1) })] });
  assertEquals(r.body, { updated: 1, failed: 0, fetched: 0 });
  assertEquals(r.urls, []);
  assertEquals(argsOf(r.calls, "svc_upsert_weather")[0], { p_user_id: "u0", p_condition: "fog", p_temp_c: 7 });
  assertEquals(argsOf(r.calls, "svc_put_weather_cache"), []);
});
Deno.test("weather-refresh: 203 is kept like 200", async () => {
  const r = await run(users(1), () => ok(203));
  assertEquals(r.body, { updated: 1, failed: 0, fetched: 1 });
  assertEquals(argsOf(r.calls, "svc_put_weather_cache").length, 1);
});
Deno.test("weather-refresh: If-Modified-Since and 304", async () => {
  const r = await run(users(1), () => new Response(null, { status: 304 }), { cache: [cached(1)] });
  assertEquals((r.inits[0].headers as Record<string, string>)["If-Modified-Since"], "Sun, 27 Dec 2026 08:00:00 GMT");
  assertEquals(r.body, { updated: 1, failed: 0, fetched: 1 });
  const put = argsOf(r.calls, "svc_put_weather_cache")[0];
  assertEquals([put.p_steps, put.p_next_fetch_at], [null, iso(3)]);
  assertEquals(argsOf(r.calls, "svc_upsert_weather")[0].p_condition, "fog");
});
Deno.test("weather-refresh: 429 and 403 stop the requests, cache still used", async () => {
  for (const status of [429, 403]) {
    const r = await run(users(1, 2, 3), () => new Response("x", { status }), {
      cache: [cached(1), cached(2, { next_fetch_at: iso(-0.5) })],
      concurrency: 1,
    });
    assertEquals(r.urls.length, 1); // the never-cached cell 3 is first and gets the refusal
    assertEquals(r.body, { updated: 2, failed: 1, fetched: 1 });
    assertEquals(argsOf(r.calls, "svc_put_weather_cache"), []);
  }
});
Deno.test("weather-refresh: failures use the cache when it covers now", async () => {
  const replies = [
    () => new Response("x", { status: 500 }),
    () => new Response("not json"),
    () => ok(200, {}, { properties: {} }),
    () => Promise.reject(new TypeError("error sending request for url (lat=1)")),
  ];
  for (const reply of replies) {
    const r = await run(users(1, 1, 2), reply, { cache: [cached(1)] });
    assertEquals(r.body, { updated: 2, failed: 3, fetched: 2 });
    assertEquals(argsOf(r.calls, "svc_put_weather_cache"), []);
  }
});
Deno.test("weather-refresh: the position is never logged", async () => {
  const lines: string[] = [];
  const real = { log: console.log, warn: console.warn, error: console.error };
  console.log = console.warn = console.error = (...a: unknown[]) => void lines.push(a.join(" "));
  try {
    await run(users(51.5), () => Promise.reject(new TypeError("error sending request for url (lat=51.5&lon=51.5)")));
  } finally {
    Object.assign(console, real);
  }
  assertEquals(lines.some((l) => l.includes("weather_fetch_failed")), true);
  assertEquals(lines.some((l) => l.includes("51.5")), false);
});
Deno.test("weather-refresh: a failed write does not stop the others", async () => {
  const r = await run(users(1, 1), () => ok(), { fail: ["u0"] });
  assertEquals(r.body, { updated: 1, failed: 1, fetched: 1 });
});
Deno.test("weather-refresh: unreadable cache means no request", async () => {
  const r = await run(users(1), () => ok(), { fail: ["svc_weather_cache"] });
  assertEquals([r.status, r.urls.length], [500, 0]);
});
Deno.test("weather-refresh: at most 300 requests a run, oldest first", async () => {
  const lats = Array.from({ length: 302 }, (_, i) => i / 10);
  const cache = lats.map((lat, i) => cached(lat, { next_fetch_at: iso(-1000 + i) }));
  const r = await run(users(...lats), () => ok(), { cache, concurrency: 1 });
  assertEquals(r.body, { updated: 302, failed: 0, fetched: 300 });
  assertEquals(r.urls.at(-1)!.includes("lat=29.9&"), true);
  assertEquals(r.pauses.slice(0, 2), [200, 400]); // the fake clock stands still
});
const reserved = (calls: unknown[][]) => argsOf(calls, "svc_reserve_weather_fetch").map((a) => a.p_next_fetch_at);
const RETRY_AT = new Date(NOW + 50 * 60_000).toISOString();

Deno.test("weather-refresh: the cell is reserved for 3 hours before the request", async () => {
  const r = await run(users(1), () => ok());
  const order = r.calls.map((c) => c[0]);
  assertEquals(order.indexOf("svc_reserve_weather_fetch") < order.indexOf("fetch"), true);
  assertEquals(argsOf(r.calls, "svc_reserve_weather_fetch"), [{ p_lat: 1, p_lon: 1, p_next_fetch_at: iso(3) }]);
});
Deno.test("weather-refresh: no reservation, no request", async () => {
  const r = await run(users(1, 2), () => ok(), { cache: [cached(1)], fail: ["svc_reserve_weather_fetch"] });
  assertEquals(r.urls, []);
  assertEquals(r.body, { updated: 1, failed: 2, fetched: 0 });
  assertEquals(argsOf(r.calls, "svc_upsert_weather"), [{ p_user_id: "u0", p_condition: "fog", p_temp_c: 7 }]);
});
Deno.test("weather-refresh: a failed request is due again in 50 minutes", async () => {
  const replies = [
    () => new Response("x", { status: 500 }),
    () => new Response("x", { status: 429 }),
    () => new Response("not json"),
    () => Promise.reject(new DOMException("timed out", "TimeoutError")),
  ];
  for (const reply of replies) {
    const r = await run(users(1), reply);
    assertEquals(reserved(r.calls), [iso(3), RETRY_AT]);
  }
});
Deno.test("weather-refresh: a forecast that cannot be saved still waits 3 hours", async () => {
  const r = await run(users(1), () => ok(), { fail: ["svc_put_weather_cache"] });
  assertEquals(r.body, { updated: 1, failed: 0, fetched: 1 });
  assertEquals(reserved(r.calls), [iso(3)]);
});
Deno.test("weather-refresh: empty steps are no forecast", async () => {
  const cache = [cached(1, { steps: [] })];
  const waiting = await run(users(1), () => ok(), { cache: [cached(1, { steps: [], next_fetch_at: iso(1) })] });
  assertEquals(waiting.body, { updated: 0, failed: 0, fetched: 0 });
  const r = await run(users(1), () => new Response(null, { status: 304 }), { cache });
  assertEquals((r.inits[0].headers as Record<string, string>)["If-Modified-Since"], undefined);
  assertEquals(r.body, { updated: 0, failed: 1, fetched: 1 });
  assertEquals(argsOf(r.calls, "svc_put_weather_cache"), []);
  assertEquals(reserved(r.calls), [iso(3), RETRY_AT]);
});
Deno.test("weather-refresh: a 429 during another cell's reservation stops that request", async () => {
  const calls: unknown[][] = [], urls: string[] = [];
  const db = wxDb(users(1, 2), calls, [cached(2)]);
  const reserving = Promise.withResolvers<void>(), refused = Promise.withResolvers<void>();
  const r = await weather(wxReq("Bearer c"), {
    env,
    db: {
      rpc: async (fn: string, args: unknown) => {
        const res = await db.rpc(fn, args);
        const a = args as { p_lat?: number; p_next_fetch_at?: string };
        if (fn === "svc_reserve_weather_fetch") {
          // Cell 1 is booked again only after its 429, which lets the booking of cell 2 finish.
          if (a.p_lat === 1 && a.p_next_fetch_at === RETRY_AT) refused.resolve();
          if (a.p_lat === 2 && a.p_next_fetch_at === iso(3)) {
            reserving.resolve();
            await refused.promise;
          }
        }
        return res;
      },
    },
    fetch: async (u: string) => {
      urls.push(u);
      await reserving.promise;
      return new Response("x", { status: 429 });
    },
    concurrency: 2,
    now: () => NOW,
    sleep: () => Promise.resolve(),
  });
  assertEquals(urls.length, 1);
  assertEquals(await r.json(), { updated: 1, failed: 1, fetched: 1 });
  const second = argsOf(calls, "svc_reserve_weather_fetch").filter((a) => a.p_lat === 2);
  assertEquals(second.map((a) => a.p_next_fetch_at), [iso(3), RETRY_AT]);
});
Deno.test("weatherNow: step choice", () => {
  const at = (steps: ReturnType<typeof step>[]) => weatherNow(steps, NOW)?.temp_c ?? null;
  assertEquals(at([step(-2, 1), step(-1, 2), step(1, 3)]), 2);
  assertEquals(at([step(0, 4), step(1, 3)]), 4);
  assertEquals(at([step(0.5, 6)]), 6);
  assertEquals(at([step(2, 6)]), null);
  assertEquals(at([step(-6, 8)]), 8);
  assertEquals(at([step(-6.5, 8)]), null);
  assertEquals(at([]), null);
});
