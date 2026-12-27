import { checkAuthorization } from "../_shared/auth.ts";
import { verifySignature } from "../_shared/hmac.ts";
import { type ReconcileDeps, reconcileEvent, type Rpc } from "../_shared/reconcile.ts";
import { logger } from "../_shared/log.ts";
import type { FetchFn } from "../_shared/revenuecat.ts";

export interface WebhookDeps {
  env: (k: string) => string | undefined;
  db: Rpc;
  fetch?: FetchFn;
  now?: () => number;
  /** schedule background work; when undefined the handler awaits it */
  waitUntil?: (p: Promise<unknown>) => void;
}

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

export async function handler(req: Request, deps: WebhookDeps): Promise<Response> {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const raw = await req.text();
  const now = deps.now ?? Date.now;

  const authExpected = deps.env("RC_WEBHOOK_AUTH");
  const secret = deps.env("RC_WEBHOOK_SIGNING_SECRET");
  // Fail closed: never accept unauthenticated billing events because of missing config.
  if (!authExpected && !secret) {
    logger.error("webhook_misconfigured_no_auth");
    return json({ error: "misconfigured" }, 500);
  }
  if (authExpected && !checkAuthorization(req.headers.get("Authorization"), authExpected)) {
    logger.warn("webhook_auth_failed");
    return json({ error: "unauthorized" }, 401);
  }
  if (secret && !(await verifySignature(secret, req.headers.get("X-RevenueCat-Webhook-Signature"), raw, now))) {
    logger.warn("webhook_signature_failed");
    return json({ error: "unauthorized" }, 401);
  }

  // deno-lint-ignore no-explicit-any
  let payload: any;
  try {
    payload = JSON.parse(raw);
  } catch {
    return json({ error: "bad_request" }, 400);
  }
  const event = payload?.event;
  if (!event || typeof event.id !== "string") return json({ error: "bad_request" }, 400);

  const env = String(event.environment ?? "PRODUCTION").toUpperCase();
  if (env === "SANDBOX" && deps.env("ALLOW_SANDBOX") !== "true") {
    logger.info("sandbox_dropped", { event_id: event.id, type: event.type });
    return json({ status: "ignored_sandbox" });
  }

  const { data, error } = await deps.db.rpc("svc_record_webhook_event", {
    p_event_id: event.id,
    p_type: String(event.type ?? ""),
    p_app_user_id: String(event.app_user_id ?? ""),
    p_environment: env,
    p_payload: payload,
  });
  if (error) {
    logger.error("record_failed", { event_id: event.id, error: error.message.slice(0, 200) });
    return json({ error: "internal" }, 500); // RevenueCat will retry
  }
  if (data === "duplicate_processed") return json({ status: "duplicate" });

  const rd: ReconcileDeps = {
    db: deps.db,
    fetch: deps.fetch,
    now: deps.now,
    apiKey: deps.env("RC_SECRET_API_KEY") ?? "",
    entitlementId: deps.env("RC_ENTITLEMENT_ID") ?? "couple_pro",
    allowSandbox: deps.env("ALLOW_SANDBOX") === "true",
  };
  const work = reconcileEvent(event.id, event, rd);
  if (deps.waitUntil) deps.waitUntil(work);
  else await work;
  logger.info("webhook_accepted", { event_id: event.id, type: event.type });
  return json({ status: "ok" });
}

if (import.meta.main) {
  const { serviceClient } = await import("../_shared/supabase.ts");
  const db = serviceClient();
  // deno-lint-ignore no-explicit-any
  const rt = (globalThis as any).EdgeRuntime;
  Deno.serve((req) =>
    handler(req, {
      env: (k) => Deno.env.get(k),
      db,
      waitUntil: rt?.waitUntil ? (p) => rt.waitUntil(p) : undefined,
    })
  );
}
