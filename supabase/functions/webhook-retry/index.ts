import { checkBearer } from "../_shared/auth.ts";
import { type ReconcileDeps, reconcileEvent, reconcileUser, type Rpc } from "../_shared/reconcile.ts";
import { logger } from "../_shared/log.ts";
import type { FetchFn } from "../_shared/revenuecat.ts";

export interface RetryDeps {
  env: (k: string) => string | undefined;
  db: Rpc & { from?: (t: string) => any };
  fetch?: FetchFn;
  now?: () => number;
}

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

export async function handler(req: Request, deps: RetryDeps): Promise<Response> {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!checkBearer(req, deps.env("CRON_SECRET"))) return json({ error: "unauthorized" }, 401);

  const rd: ReconcileDeps = {
    db: deps.db,
    fetch: deps.fetch,
    now: deps.now,
    apiKey: deps.env("RC_SECRET_API_KEY") ?? "",
    entitlementId: deps.env("RC_ENTITLEMENT_ID") ?? "couple_pro",
  };
  const { data, error } = await deps.db.rpc("svc_pending_webhook_events", { p_limit: 50 });
  if (error) return json({ error: "internal" }, 500);
  // deno-lint-ignore no-explicit-any
  const rows = (data as any[]) ?? [];
  let ok = 0, failed = 0;
  for (const r of rows) {
    // deno-lint-ignore no-explicit-any
    const payload: any = typeof r.payload === "string" ? JSON.parse(r.payload) : r.payload;
    const event = payload?.event ?? { app_user_id: r.app_user_id };
    if (await reconcileEvent(r.event_id, event, rd)) ok++; else failed++;
  }

  // entitlement_refresh outbox rows (refresh_my_entitlement_request): claimed via the generic notification
  // claim RPC is NOT possible (they have no tokens); handled only when the DB exposes them through
  // svc_claim_entitlement_refreshes (not in CONTRACTS.md) -- documented deviation: skipped if absent.
  let refreshed = 0;
  const cl = await deps.db.rpc("svc_claim_entitlement_refreshes", { p_limit: 50 });
  if (!cl.error && Array.isArray(cl.data)) {
    for (const row of cl.data as { recipient_id: string }[]) {
      try {
        await reconcileUser(row.recipient_id, rd);
        refreshed++;
      } catch (e) {
        logger.error("refresh_failed", { error: (e as Error).message.slice(0, 200) });
      }
    }
  }
  logger.info("retry_done", { processed: ok, failed, refreshed });
  return json({ processed: ok, failed, refreshed });
}

if (import.meta.main) {
  const { serviceClient } = await import("../_shared/supabase.ts");
  const db = serviceClient();
  Deno.serve((req) => handler(req, { env: (k) => Deno.env.get(k), db }));
}
