import { checkBearer } from "../_shared/auth.ts";
import type { Rpc } from "../_shared/reconcile.ts";
import { logger } from "../_shared/log.ts";

export const PURGE_BUCKETS = ["memories", "voices", "doodles"] as const;
export interface StorageLike {
  from(bucket: string): {
    list(path: string, opts?: { limit?: number; offset?: number }): PromiseLike<{ data: { name: string; id: string | null }[] | null; error: unknown }>;
    remove(paths: string[]): PromiseLike<{ error: unknown }>;
  };
}
export interface PurgeDeps {
  env: (k: string) => string | undefined;
  db: Rpc;
  storage: StorageLike;
}

/** Recursively list files under prefix (entries with id === null are folders). */
export async function listAll(s: StorageLike, bucket: string, prefix: string): Promise<string[]> {
  const out: string[] = [];
  const PAGE = 1000;
  for (let offset = 0;; offset += PAGE) {
    const { data } = await s.from(bucket).list(prefix, { limit: PAGE, offset });
    const page = data ?? [];
    for (const e of page) {
      const p = `${prefix}/${e.name}`;
      if (e.id === null) out.push(...await listAll(s, bucket, p));
      else out.push(p);
    }
    if (page.length < PAGE) break;
  }
  return out;
}

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

export async function handler(req: Request, deps: PurgeDeps): Promise<Response> {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!checkBearer(req, deps.env("CRON_SECRET"))) return json({ error: "unauthorized" }, 401);
  const { data, error } = await deps.db.rpc("svc_purge_archived_couples");
  if (error) return json({ error: "internal" }, 500);
  const couples = ((data as { couple_id: string }[]) ?? []).map((r) => r.couple_id);
  let removed = 0;
  for (const id of couples) {
    for (const bucket of PURGE_BUCKETS) {
      const files = await listAll(deps.storage, bucket, id);
      for (let i = 0; i < files.length; i += 100) {
        await deps.storage.from(bucket).remove(files.slice(i, i + 100));
        removed += Math.min(100, files.length - i);
      }
    }
  }
  logger.info("purge_done", { couples: couples.length, files: removed });
  return json({ couples: couples.length, files: removed });
}

if (import.meta.main) {
  const { serviceClient } = await import("../_shared/supabase.ts");
  const db = serviceClient();
  Deno.serve((req) => handler(req, { env: (k) => Deno.env.get(k), db, storage: db.storage as unknown as StorageLike }));
}
