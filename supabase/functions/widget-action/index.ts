import { logger } from "../_shared/log.ts";
import type { Rpc } from "../_shared/reconcile.ts";

export interface WidgetDeps {
  db: Rpc;
}

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

const TOKEN_RE = /^[0-9a-f]{64}$/i;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function handler(req: Request, deps: WidgetDeps): Promise<Response> {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const m = /^Bearer (.+)$/.exec(req.headers.get("Authorization") ?? "");
  if (!m || !TOKEN_RE.test(m[1])) return json({ error: "unauthorized" }, 401);

  let body: { action?: unknown; client_id?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: "bad_request" }, 400);
  }
  if (
    !body || (body.action !== "tap" && body.action !== "tuck_in") ||
    typeof body.client_id !== "string" || !UUID_RE.test(body.client_id)
  ) return json({ error: "bad_request" }, 400);

  const hash = await sha256Hex(m[1].toLowerCase());
  const { data, error } = await deps.db.rpc("svc_widget_action", {
    p_token_hash: hash,
    p_action: body.action,
    p_client_id: body.client_id,
  });
  let status = 200;
  if (error) {
    const msg = String((error as { message?: string }).message ?? "");
    if (msg.includes("INVALID_TOKEN")) status = 401;
    else if (msg.includes("RATE_LIMITED")) status = 429;
    else if (msg.includes("PARTNER_NOT_SLEEPING") || msg.includes("ALREADY_TUCKED_IN")) status = 409;
    else status = 500;
  }
  logger.info("widget_action", { action: body.action, status });
  if (status === 200) return json(data ?? {});
  const err = { 401: "unauthorized", 429: "rate_limited", 409: "conflict", 500: "internal" }[status];
  return json({ error: err }, status);
}

if (import.meta.main) {
  const { serviceClient } = await import("../_shared/supabase.ts");
  const db = serviceClient();
  Deno.serve((req) => handler(req, { db }));
}
