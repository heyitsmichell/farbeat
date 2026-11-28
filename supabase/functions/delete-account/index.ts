import type { Rpc } from "../_shared/reconcile.ts";
import { deleteSubscriber, type FetchFn } from "../_shared/revenuecat.ts";
import { logger } from "../_shared/log.ts";

export interface DeleteDeps {
  env: (k: string) => string | undefined;
  getUserId: (jwt: string) => Promise<string | null>;
  db: Rpc;
  removeStorage: (bucket: string, paths: string[]) => Promise<void>;
  deleteAuthUser: (uid: string) => Promise<void>;
  fetch?: FetchFn;
  /** Clock in ms (tests). */
  now?: () => number;
}

const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type, apikey, x-client-info",
  "access-control-allow-methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "content-type": "application/json" } });

export function groupByBucket(paths: string[]): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const p of paths) {
    const i = p.indexOf("/");
    if (i < 1) continue;
    const b = p.slice(0, i);
    (m.get(b) ?? m.set(b, []).get(b)!).push(p.slice(i + 1));
  }
  return m;
}

/** Max age of the sign-in used to authorize deletion. */
export const REAUTH_WINDOW_SEC = 300;
const FRESH_METHODS = new Set(["otp", "magiclink", "oauth"]);

/**
 * True when the JWT carries an amr entry for a fresh sign-in. The signature was already
 * verified by auth.getUser, so only the payload is decoded here.
 */
export function hasFreshAuth(jwt: string, nowMs: number): boolean {
  try {
    const part = jwt.split(".")[1];
    if (!part) return false;
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=");
    const payload = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))));
    const amr = payload?.amr;
    if (!Array.isArray(amr)) return false;
    const cutoff = Math.floor(nowMs / 1000) - REAUTH_WINDOW_SEC;
    return amr.some((a: { method?: unknown; timestamp?: unknown }) =>
      typeof a?.method === "string" && FRESH_METHODS.has(a.method) && typeof a.timestamp === "number" && a.timestamp >= cutoff
    );
  } catch {
    return false;
  }
}

export async function handler(req: Request, deps: DeleteDeps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const h = req.headers.get("Authorization") ?? "";
  const jwt = h.startsWith("Bearer ") ? h.slice(7) : "";
  const uid = jwt ? await deps.getUserId(jwt) : null;
  if (!uid) return json({ error: "unauthorized" }, 401);
  if (!hasFreshAuth(jwt, (deps.now ?? Date.now)())) return json({ error: "reauth_required" }, 403);

  try {
    const { data, error } = await deps.db.rpc("svc_delete_user_content", { p_user_id: uid });
    if (error) throw new Error(error.message);
    // Storage failures must not block the right to erasure: log counts only and continue.
    let storageFailed = 0, storageTotal = 0;
    for (const [bucket, paths] of groupByBucket((data as string[]) ?? [])) {
      for (let i = 0; i < paths.length; i += 100) {
        const batch = paths.slice(i, i + 100);
        storageTotal += batch.length;
        try {
          await deps.removeStorage(bucket, batch);
        } catch {
          storageFailed += batch.length;
        }
      }
    }
    if (storageFailed) logger.error("storage_cleanup_failed", { failed: storageFailed, total: storageTotal });
    const key = deps.env("RC_SECRET_API_KEY");
    if (key) await deleteSubscriber(uid, key, deps.fetch);
    else logger.warn("revenuecat_delete_skipped");
    await deps.deleteAuthUser(uid);
    logger.info("account_deleted");
    return json({ deleted: true });
  } catch (e) {
    logger.error("delete_failed", { error: (e as Error).message.slice(0, 200) });
    return json({ error: "internal" }, 500);
  }
}

if (import.meta.main) {
  const { serviceClient } = await import("../_shared/supabase.ts");
  const db = serviceClient();
  Deno.serve((req) =>
    handler(req, {
      env: (k) => Deno.env.get(k),
      db,
      getUserId: async (jwt) => (await db.auth.getUser(jwt)).data.user?.id ?? null,
      removeStorage: async (b, p) => {
        const { error } = await db.storage.from(b).remove(p);
        if (error) throw new Error(error.message);
      },
      deleteAuthUser: async (uid) => {
        const { error } = await db.auth.admin.deleteUser(uid);
        if (error) throw new Error(error.message);
      },
    })
  );
}
