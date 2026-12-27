import { checkBearer } from "../_shared/auth.ts";
import type { Rpc } from "../_shared/reconcile.ts";
import { logger } from "../_shared/log.ts";

export const PURGE_BUCKETS = ["memories", "voices", "doodles", "videos"] as const;
/** Max orphan prefixes removed per bucket per run by the reconciliation step. */
export const ORPHAN_LIMIT = 50;
/** The only buckets svc_dead_files may name. */
const DEAD_FILE_BUCKETS = ["exports", "evidence", "memories", "doodles", "voices"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface StorageLike {
  from(bucket: string): {
    list(path: string, opts?: { limit?: number; offset?: number }): PromiseLike<{ data: { name: string; id: string | null }[] | null; error: unknown }>;
    remove(paths: string[]): PromiseLike<{ error: unknown }>;
  };
}

export interface PurgeDeps {
  env: (k: string) => string | undefined;
  /** `from` is only used by the orphan reconciliation (service role). */
  db: Rpc & { from?: (t: string) => { select(cols: string): { in(col: string, v: string[]): PromiseLike<{ data: { id: string }[] | null; error: unknown }> } } };
  storage: StorageLike;
}

/** Recursively list files under prefix (entries with id === null are folders). Throws on a list error. */
export async function listAll(s: StorageLike, bucket: string, prefix: string): Promise<string[]> {
  const out: string[] = [];
  const PAGE = 1000;
  for (let offset = 0;; offset += PAGE) {
    const { data, error } = await s.from(bucket).list(prefix, { limit: PAGE, offset });
    if (error) throw new Error("storage_list_failed");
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

/** Remove all objects under prefix. Returns the number actually removed and whether anything failed. */
async function purgePrefix(s: StorageLike, bucket: string, prefix: string): Promise<{ removed: number; failed: boolean }> {
  let removed = 0, failed = false;
  let files: string[];
  try {
    files = await listAll(s, bucket, prefix);
  } catch {
    return { removed, failed: true };
  }
  for (let i = 0; i < files.length; i += 100) {
    const batch = files.slice(i, i + 100);
    const { error } = await s.from(bucket).remove(batch);
    if (error) failed = true;
    else removed += batch.length;
  }
  return { removed, failed };
}

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

export async function handler(req: Request, deps: PurgeDeps): Promise<Response> {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!checkBearer(req, deps.env("CRON_SECRET"))) return json({ error: "unauthorized" }, 401);

  const { data, error } = await deps.db.rpc("svc_purge_archived_couples");
  if (error) return json({ error: "internal" }, 500);
  const couples = ((data as { couple_id: string }[]) ?? []).map((r) => r.couple_id);

  let removed = 0, failures = 0;
  for (const id of couples) {
    for (const bucket of PURGE_BUCKETS) {
      const r = await purgePrefix(deps.storage, bucket, id);
      removed += r.removed;
      if (r.failed) {
        failures++;
        // Rows are already gone, so the reconciliation below retries these prefixes on a later run.
        logger.error("purge_storage_failed", { couple: id.slice(0, 8), bucket });
      }
    }
  }

  // Reconciliation: remove top-level prefixes whose couple no longer exists (earlier failed cleanups).
  let orphans = 0;
  if (deps.db.from) {
    for (const bucket of PURGE_BUCKETS) {
      try {
        const { data: top, error: le } = await deps.storage.from(bucket).list("", { limit: 1000 });
        if (le || !top) {
          logger.error("purge_reconcile_list_failed", { bucket });
          continue;
        }
        const ids = top.filter((e) => e.id === null && UUID.test(e.name)).map((e) => e.name);
        if (!ids.length) continue;
        // Look up in chunks of 100 so the PostgREST GET URL stays short.
        const alive = new Set<string>();
        let queryFailed = false;
        for (let i = 0; i < ids.length && !queryFailed; i += 100) {
          const { data: live, error: qe } = await deps.db.from("couples").select("id").in("id", ids.slice(i, i + 100));
          if (qe || !live) queryFailed = true;
          else for (const r of live) alive.add(r.id);
        }
        if (queryFailed) {
          logger.error("purge_reconcile_query_failed", { bucket });
          continue;
        }
        for (const id of ids.filter((i) => !alive.has(i)).slice(0, ORPHAN_LIMIT)) {
          const r = await purgePrefix(deps.storage, bucket, id);
          removed += r.removed;
          if (r.failed) {
            failures++;
            logger.error("purge_storage_failed", { couple: id.slice(0, 8), bucket });
          } else orphans++;
        }
      } catch {
        logger.error("purge_reconcile_failed", { bucket });
      }
    }
  }

  // Little videos that ended, were taken back or were never sent (files of an open report are not in the list).
  try {
    const { data: dead, error: de } = await deps.db.rpc("svc_dead_videos", { p_limit: 500 });
    if (de) throw de;
    const paths = (Array.isArray(dead) ? dead : []).filter((p): p is string => typeof p === "string");
    for (let i = 0; i < paths.length; i += 100) {
      const batch = paths.slice(i, i + 100);
      const { error: re } = await deps.storage.from("videos").remove(batch);
      if (re) {
        failures++; // still listed tomorrow
        logger.error("purge_videos_failed", { files: batch.length });
      } else removed += batch.length;
    }
  } catch {
    failures++;
    logger.error("purge_videos_list_failed", {});
  }
  // Old exports, finished evidence and files no row uses.
  try {
    const { data: dead, error: de } = await deps.db.rpc("svc_dead_files", { p_limit: 500 });
    if (de) throw de;
    const byBucket = new Map<string, string[]>();
    let ignored = 0;
    for (const f of (Array.isArray(dead) ? dead : []) as { bucket?: unknown; name?: unknown }[]) {
      if (typeof f?.bucket !== "string" || !DEAD_FILE_BUCKETS.includes(f.bucket) || typeof f.name !== "string" || !f.name) {
        ignored++;
        continue;
      }
      byBucket.set(f.bucket, [...(byBucket.get(f.bucket) ?? []), f.name]);
    }
    if (ignored) {
      failures += ignored;
      logger.error("purge_dead_files_ignored", { files: ignored });
    }
    for (const [bucket, paths] of byBucket) {
      for (let i = 0; i < paths.length; i += 100) {
        const batch = paths.slice(i, i + 100);
        const { error: re } = await deps.storage.from(bucket).remove(batch);
        if (re) {
          failures++; // still listed tomorrow
          logger.error("purge_dead_files_failed", { bucket, files: batch.length });
        } else removed += batch.length;
      }
    }
  } catch {
    failures++;
    logger.error("purge_dead_files_list_failed", {});
  }
  logger.info("purge_done", { couples: couples.length, files: removed, failures, orphans });
  return json({ couples: couples.length, files: removed, failures, orphans });
}

if (import.meta.main) {
  const { serviceClient } = await import("../_shared/supabase.ts");
  const db = serviceClient();
  Deno.serve((req) => handler(req, { env: (k) => Deno.env.get(k), db: db as unknown as PurgeDeps["db"], storage: db.storage as unknown as StorageLike }));
}
