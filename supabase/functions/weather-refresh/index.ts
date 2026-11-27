import { checkBearer } from "../_shared/auth.ts";
import { logger } from "../_shared/log.ts";
import type { Rpc } from "../_shared/reconcile.ts";
import type { FetchFn } from "../_shared/revenuecat.ts";
import { type Condition, mapWeatherCode } from "../_shared/weather.ts";

export interface WeatherDeps {
  env: (k: string) => string | undefined;
  db: Rpc;
  fetch?: FetchFn;
  timeoutMs?: number;
  concurrency?: number;
}

interface Target { user_id: string; lat: number; lon: number }

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

async function fetchWeather(
  lat: number,
  lon: number,
  f: FetchFn,
  timeoutMs: number,
): Promise<{ condition: Condition; temp_c: number }> {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code,is_day`;
  const res = await f(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`open-meteo ${res.status}`);
  const j = await res.json();
  const c = j?.current;
  if (!c || typeof c.temperature_2m !== "number" || typeof c.weather_code !== "number") throw new Error("bad_payload");
  return { condition: mapWeatherCode(c.weather_code), temp_c: c.temperature_2m };
}

async function pool<T>(items: T[], limit: number, fn: (t: T) => Promise<void>) {
  let i = 0;
  const worker = async () => {
    while (i < items.length) await fn(items[i++]);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

export async function handler(req: Request, deps: WeatherDeps): Promise<Response> {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!checkBearer(req, deps.env("CRON_SECRET"))) return json({ error: "unauthorized" }, 401);
  const f: FetchFn = deps.fetch ?? ((u, i) => fetch(u, i));
  const { data, error } = await deps.db.rpc("svc_weather_targets", {});
  if (error) return json({ error: "internal" }, 500);
  const targets = (Array.isArray(data) ? data : []) as Target[];

  const groups = new Map<string, { lat: number; lon: number; users: string[] }>();
  for (const t of targets) {
    const k = `${t.lat},${t.lon}`;
    const g = groups.get(k) ?? { lat: Number(t.lat), lon: Number(t.lon), users: [] };
    g.users.push(t.user_id);
    groups.set(k, g);
  }
  let updated = 0, failed = 0;
  await pool([...groups.values()], deps.concurrency ?? 5, async (g) => {
    let w;
    try {
      w = await fetchWeather(g.lat, g.lon, f, deps.timeoutMs ?? 8000);
    } catch (e) {
      failed += g.users.length;
      logger.warn("weather_fetch_failed", { error: (e as Error).message.slice(0, 100) });
      return;
    }
    for (const u of g.users) {
      const r = await deps.db.rpc("svc_upsert_weather", { p_user_id: u, p_condition: w.condition, p_temp_c: w.temp_c });
      if (r.error) failed++; else updated++;
    }
  });
  logger.info("weather_done", { updated, failed });
  return json({ updated, failed });
}

if (import.meta.main) {
  const { serviceClient } = await import("../_shared/supabase.ts");
  const db = serviceClient();
  Deno.serve((req) => handler(req, { env: (k) => Deno.env.get(k), db }));
}
