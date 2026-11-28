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
  /** Android channel created by the app (src/lib/notifications.ts). Without it FCM falls back to "Miscellaneous". */
  channelId?: string;
}

export function buildMessages(n: Due): ExpoMessage[] {
  return (n.tokens ?? []).map((to) => {
    if (n.silent) {
      return { to, data: n.data ?? {}, priority: "normal", _contentAvailable: true } as ExpoMessage;
    }
    const m: ExpoMessage = { to, title: n.title ?? "", body: n.body ?? "", data: n.data ?? {}, priority: "high", sound: "default", channelId: "default" };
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
  /** `from` is only used to prune dead push tokens (service role bypasses RLS). */
  db: Rpc & { from?: (t: string) => { delete(): { eq(col: string, v: string): PromiseLike<{ error: unknown }> } } };
  fetch?: FetchFn;
  now?: () => number;
}

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

interface Ticket { status?: string; details?: { error?: string } }

export async function handler(req: Request, deps: DispatchDeps): Promise<Response> {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!checkBearer(req, deps.env("CRON_SECRET"))) return json({ error: "unauthorized" }, 401);
  const f = deps.fetch ?? fetch;

  const { data, error } = await deps.db.rpc("svc_claim_due_notifications", { p_limit: 100 });
  if (error) return json({ error: "internal" }, 500);
  const due = ((data as Due[]) ?? []);

  // Per notification: how many messages were accepted, and how many failed in a way worth retrying.
  const accepted = new Map<string, number>();
  const retriable = new Map<string, number>();
  const bump = (m: Map<string, number>, id: string) => m.set(id, (m.get(id) ?? 0) + 1);

  const expo: { id: string; msg: ExpoMessage }[] = [];
  let live = 0;
  for (const n of due) {
    const kind = (n.data as { kind?: string } | null)?.kind;
    if (kind === "visit_live_activity") {
      const keyId = deps.env("APNS_KEY_ID"), teamId = deps.env("APNS_TEAM_ID"),
        p8 = deps.env("APNS_KEY_P8"), bundleId = deps.env("APNS_BUNDLE_ID");
      if (keyId && teamId && p8 && bundleId) {
        for (const t of n.tokens ?? []) {
          try {
            const r = await sendLiveActivity(t, n.data ?? {}, { keyId, teamId, p8, bundleId }, f, Math.floor((deps.now ?? Date.now)() / 1000));
            if (r.ok) {
              live++;
              bump(accepted, n.id);
            } else if (!r.skipped) bump(retriable, n.id);
          } catch (e) {
            bump(retriable, n.id);
            logger.error("apns_failed", { error: (e as Error).message.slice(0, 100) });
          }
        }
      }
      continue;
    }
    for (const msg of buildMessages(n)) expo.push({ id: n.id, msg });
  }

  let sent = 0, failed = 0;
  const dead = new Set<string>();
  const token = deps.env("EXPO_ACCESS_TOKEN");
  for (const part of chunk(expo, 100)) {
    let tickets: Ticket[] | null = null;
    try {
      const res = await f("https://exp.host/--/api/v2/push/send", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(part.map((p) => p.msg)),
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) {
        try {
          const body = await res.json() as { data?: unknown };
          tickets = Array.isArray(body?.data) ? body.data as Ticket[] : null;
        } catch {
          tickets = null;
        }
      } else {
        await res.body?.cancel();
        logger.warn("expo_http", { status: res.status });
      }
    } catch (e) {
      logger.error("expo_failed", { error: (e as Error).message.slice(0, 100) });
    }
    part.forEach((p, i) => {
      const t = tickets?.[i];
      if (t?.status === "ok") {
        sent++;
        bump(accepted, p.id);
      } else if (t?.details?.error === "DeviceNotRegistered") {
        failed++;
        dead.add(p.msg.to);
      } else {
        failed++;
        bump(retriable, p.id);
      }
    });
  }

  let pruned = 0;
  if (dead.size && deps.db.from) {
    for (const t of dead) {
      try {
        const { error: de } = await deps.db.from("push_tokens").delete().eq("token", t);
        if (de) logger.warn("token_prune_failed"); else pruned++;
      } catch {
        logger.warn("token_prune_failed");
      }
    }
  }

  // Notifications with a retriable failure and no accepted message stay unmarked. Their claim
  // expires after 5 minutes (svc_claim_due_notifications), so they are picked up again.
  const done = due.filter((d) => (accepted.get(d.id) ?? 0) > 0 || (retriable.get(d.id) ?? 0) === 0).map((d) => d.id);
  if (done.length) {
    const { error: e2 } = await deps.db.rpc("svc_mark_notifications_sent", { p_ids: done });
    if (e2) return json({ error: "internal" }, 500);
  }
  logger.info("dispatch_done", { claimed: due.length, marked: done.length, expo: sent, expo_failed: failed, pruned, live });
  return json({ claimed: due.length, sent, failed, live, marked: done.length, pruned });
}

if (import.meta.main) {
  const { serviceClient } = await import("../_shared/supabase.ts");
  const db = serviceClient();
  Deno.serve((req) => handler(req, { env: (k) => Deno.env.get(k), db }));
}
