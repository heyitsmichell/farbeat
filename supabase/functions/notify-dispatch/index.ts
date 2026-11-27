import { checkBearer } from "../_shared/auth.ts";
import { type Rpc } from "../_shared/reconcile.ts";
import { sendLiveActivity } from "../_shared/apns.ts";
import { logger } from "../_shared/log.ts";
import type { FetchFn } from "../_shared/revenuecat.ts";

export interface Due {
  id: string;
  recipient_id: string;
  tokens: string[];
  title: string | null;
  body: string | null;
  data: Record<string, unknown> | null;
  silent: boolean;
  collapse_key: string | null;
}

export interface ExpoMessage {
  to: string;
  data?: Record<string, unknown>;
  priority: "normal" | "high";
  _contentAvailable?: boolean;
  title?: string;
  body?: string;
  sound?: "default";
  collapseId?: string;
}

export function buildMessages(n: Due): ExpoMessage[] {
  return (n.tokens ?? []).map((to) => {
    if (n.silent) {
      return { to, data: n.data ?? {}, priority: "normal", _contentAvailable: true } as ExpoMessage;
    }
    const m: ExpoMessage = { to, title: n.title ?? "", body: n.body ?? "", data: n.data ?? {}, priority: "high", sound: "default" };
    if (n.collapse_key) m.collapseId = n.collapse_key;
    return m;
  });
}

export function chunk<T>(a: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < a.length; i += n) out.push(a.slice(i, i + n));
  return out;
}

export interface DispatchDeps {
  env: (k: string) => string | undefined;
  db: Rpc;
  fetch?: FetchFn;
  now?: () => number;
}

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

export async function handler(req: Request, deps: DispatchDeps): Promise<Response> {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!checkBearer(req, deps.env("CRON_SECRET"))) return json({ error: "unauthorized" }, 401);
  const f = deps.fetch ?? fetch;

  const { data, error } = await deps.db.rpc("svc_claim_due_notifications", { p_limit: 100 });
  if (error) return json({ error: "internal" }, 500);
  const due = ((data as Due[]) ?? []);

  const expo: ExpoMessage[] = [];
  let live = 0;
  for (const n of due) {
    const kind = (n.data as { kind?: string } | null)?.kind;
    if (kind === "visit_live_activity") {
      const keyId = deps.env("APNS_KEY_ID"), teamId = deps.env("APNS_TEAM_ID"),
        p8 = deps.env("APNS_KEY_P8"), bundleId = deps.env("APNS_BUNDLE_ID");
      if (keyId && teamId && p8 && bundleId) {
        for (const t of n.tokens ?? []) {
          try {
            if (await sendLiveActivity(t, n.data ?? {}, { keyId, teamId, p8, bundleId }, f, Math.floor((deps.now ?? Date.now)() / 1000))) live++;
          } catch (e) {
            logger.error("apns_failed", { error: (e as Error).message.slice(0, 100) });
          }
        }
      }
      continue;
    }
    expo.push(...buildMessages(n));
  }

  let sent = 0;
  const token = deps.env("EXPO_ACCESS_TOKEN");
  for (const part of chunk(expo, 100)) {
    try {
      const res = await f("https://exp.host/--/api/v2/push/send", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(part),
      });
      await res.body?.cancel();
      if (res.ok) sent += part.length;
      else logger.warn("expo_http", { status: res.status });
    } catch (e) {
      logger.error("expo_failed", { error: (e as Error).message.slice(0, 100) });
    }
  }

  if (due.length) {
    const { error: e2 } = await deps.db.rpc("svc_mark_notifications_sent", { p_ids: due.map((d) => d.id) });
    if (e2) return json({ error: "internal" }, 500);
  }
  logger.info("dispatch_done", { claimed: due.length, expo: sent, live });
  return json({ claimed: due.length, sent, live });
}

if (import.meta.main) {
  const { serviceClient } = await import("../_shared/supabase.ts");
  const db = serviceClient();
  Deno.serve((req) => handler(req, { env: (k) => Deno.env.get(k), db }));
}
