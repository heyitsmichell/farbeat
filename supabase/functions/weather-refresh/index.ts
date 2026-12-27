import { checkBearer } from "../_shared/auth.ts";
import { logger } from "../_shared/log.ts";
import type { Rpc } from "../_shared/reconcile.ts";
import type { FetchFn } from "../_shared/revenuecat.ts";
import { type Step, toSteps, weatherNow } from "../_shared/weather.ts";

// Weather from MET Norway. Their terms: api.met.no/doc/TermsOfService
const URL_BASE = "https://api.met.no/weatherapi/locationforecast/2.0/compact";
const USER_AGENT = "Farbeat/1.0 https://farbeat.farbeat-app.workers.dev";
const MIN_REFETCH_MS = 3 * 3_600_000;
const RETRY_MS = 50 * 60_000; // after a failed request: the second run from now
const GAP_MS = 200; // at most 5 requests a second
const MAX_REQUESTS = 300; // per run, oldest first
const CACHE_BATCH = 500; // stays under the API's row limit

export interface WeatherDeps {
  env: (k: string) => string | undefined;
  db: Rpc;
  fetch?: FetchFn;
  timeoutMs?: number;
  concurrency?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<unknown>;
}

interface Target { user_id: string; lat: number; lon: number }
interface Cached { lat: number; lon: number; steps: Step[]; last_modified: string | null; next_fetch_at: string }
interface Cell { lat: number; lon: number; users: string[]; cached?: Cached }

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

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
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const limit = deps.concurrency ?? 5;
  const { data, error } = await deps.db.rpc("svc_weather_targets", {});
  if (error) return json({ error: "internal" }, 500);
  const targets = (Array.isArray(data) ? data : []) as Target[];

  const cells = new Map<string, Cell>();
  for (const t of targets) {
    const k = `${Number(t.lat)},${Number(t.lon)}`;
    const g = cells.get(k) ?? { lat: Number(t.lat), lon: Number(t.lon), users: [] };
    g.users.push(t.user_id);
    cells.set(k, g);
  }

  // Without the cache we can't know what may be requested, so a failed read ends the run.
  const all = [...cells.values()];
  for (let i = 0; i < all.length; i += CACHE_BATCH) {
    const p_cells = all.slice(i, i + CACHE_BATCH).map(({ lat, lon }) => ({ lat, lon }));
    const r = await deps.db.rpc("svc_weather_cache", { p_cells });
    if (r.error) return json({ error: "internal" }, 500);
    for (const row of (Array.isArray(r.data) ? r.data : []) as Cached[]) {
      const g = cells.get(`${Number(row.lat)},${Number(row.lon)}`);
      if (g) g.cached = row;
    }
  }

  const dueAt = (g: Cell) => g.cached ? Date.parse(g.cached.next_fetch_at) : 0;
  const start = now();
  const due = all.filter((g) => dueAt(g) <= start).sort((a, b) => dueAt(a) - dueAt(b)).slice(0, MAX_REQUESTS);
  const asked = new Set(due);
  let updated = 0, failed = 0, fetched = 0, stopped = false, slot = 0;

  async function write(g: Cell, steps: Step[] | undefined, requestFailed = false) {
    if (requestFailed) failed += g.users.length;
    const w = steps && weatherNow(steps, now());
    if (!w) return;
    for (const u of g.users) {
      const r = await deps.db.rpc("svc_upsert_weather", { p_user_id: u, p_condition: w.condition, p_temp_c: w.temp_c });
      if (!r.error) updated++;
      else if (!requestFailed) failed++;
    }
  }

  async function keep(g: Cell, steps: Step[] | null, lastModified: string | null, expires: string | null) {
    const exp = Date.parse(expires ?? "");
    const next = Math.max(Number.isNaN(exp) ? 0 : exp, now() + MIN_REFETCH_MS);
    const r = await deps.db.rpc("svc_put_weather_cache", {
      p_lat: g.lat,
      p_lon: g.lon,
      p_steps: steps,
      p_last_modified: lastModified,
      p_next_fetch_at: new Date(next).toISOString(),
    });
    if (r.error) logger.warn("weather_cache_write_failed");
  }

  /** Sets when the cell may be asked next, keeping its forecast. */
  async function reserve(g: Cell, ms: number) {
    const r = await deps.db.rpc("svc_reserve_weather_fetch", {
      p_lat: g.lat,
      p_lon: g.lon,
      p_next_fetch_at: new Date(now() + ms).toISOString(),
    });
    return !r.error;
  }

  async function refresh(g: Cell) {
    const t = now();
    const wait = Math.max(0, slot - t);
    slot = Math.max(t, slot) + GAP_MS;
    if (wait) await sleep(wait);
    if (stopped) return write(g, g.cached?.steps);
    // Booked before asking: if the answer cannot be saved, the cell still waits its 3 hours.
    if (!await reserve(g, MIN_REFETCH_MS)) {
      logger.warn("weather_reserve_failed");
      return write(g, g.cached?.steps, true);
    }
    // A refusal may have arrived while the cell was being booked.
    if (stopped) {
      if (!await reserve(g, RETRY_MS)) logger.warn("weather_retry_write_failed");
      return write(g, g.cached?.steps);
    }
    // A cell only booked so far has empty steps: there is no forecast that a 304 could confirm.
    const known = g.cached?.steps.length ? g.cached : undefined;

    let steps: Step[];
    let status: number | undefined;
    try {
      const headers: Record<string, string> = { "User-Agent": USER_AGENT };
      if (known?.last_modified) headers["If-Modified-Since"] = known.last_modified;
      fetched++;
      const res = await f(`${URL_BASE}?lat=${g.lat}&lon=${g.lon}`, {
        headers,
        signal: AbortSignal.timeout(deps.timeoutMs ?? 8000),
      });
      status = res.status;
      if (status === 200 || status === 203) {
        if (status === 203) logger.warn("weather_api_deprecated", { status });
        steps = toSteps(await res.json(), now());
        await keep(g, steps, res.headers.get("last-modified"), res.headers.get("expires"));
      } else {
        await res.body?.cancel();
        if (status === 304 && known) {
          steps = known.steps;
          await keep(g, null, known.last_modified, res.headers.get("expires"));
        } else {
          if (status === 429 || status === 403) stopped = true;
          throw new Error("bad_status");
        }
      }
    } catch (e) {
      // Never log the error message: a network error carries the URL, and with it the position.
      logger.warn(stopped ? "weather_requests_stopped" : "weather_fetch_failed", { status, error: (e as Error).name });
      // Tried again sooner than 3 hours, but behind the cells that have waited longer.
      if (!await reserve(g, RETRY_MS)) logger.warn("weather_retry_write_failed");
      return write(g, g.cached?.steps, true);
    }
    await write(g, steps);
  }

  await pool(all.filter((g) => !asked.has(g)), limit, (g) => write(g, g.cached?.steps));
  await pool(due, limit, refresh);

  const cleaned = await deps.db.rpc("svc_clean_weather_cache", {});
  if (cleaned.error) logger.warn("weather_cache_clean_failed");
  logger.info("weather_done", { updated, failed, fetched });
  return json({ updated, failed, fetched });
}

if (import.meta.main) {
  const { serviceClient } = await import("../_shared/supabase.ts");
  const db = serviceClient();
  Deno.serve((req) => handler(req, { env: (k) => Deno.env.get(k), db }));
}
