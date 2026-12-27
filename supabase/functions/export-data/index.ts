import { logger } from "../_shared/log.ts";

export const ROW_CAP = 20_000;
export const PAGE = 250;
export const EXPORT_BYTE_BUDGET = 25 * 1024 * 1024;
export const SIGN_SECONDS = 7 * 24 * 3600;
const MEMORY_URL_CAP = 500;
const encoder = new TextEncoder();
const jsonByteLength = (value: unknown, space?: number) => encoder.encode(JSON.stringify(value, null, space) ?? "null").byteLength;
const EXPORT_ENVELOPE_RESERVE = 2_048;

/** key, table, and the column holding the caller's id. Only rows the caller wrote or owns. */
export interface Sort {
  table: string;
  /** The column filtered on. */
  col: string;
  /** Sort column; created_at when absent. */
  order?: string;
  /** Unique columns that keep pages stable when the sort column ties; id when absent. */
  tie?: string[];
}
export const SOURCES: (Sort & { key: string; only?: [string, string] })[] = [
  { key: "profile", table: "profiles", col: "id", order: "id", tie: [] },
  { key: "prefs", table: "user_prefs", col: "user_id", order: "user_id", tie: [] },
  { key: "vibes", table: "vibe_checkins", col: "user_id" },
  { key: "taps", table: "taps", col: "sender_id" },
  { key: "heartbeats", table: "heartbeats", col: "sender_id" },
  { key: "touches", table: "touches", col: "sender_id" },
  { key: "touch_patterns", table: "touch_patterns", col: "created_by" },
  { key: "hand_holds", table: "hand_holds", col: "user_id" },
  { key: "tuck_ins", table: "tuck_ins", col: "sender_id" },
  { key: "letters", table: "letters", col: "author_id" },
  { key: "memories", table: "memories", col: "user_id" },
  { key: "doodles", table: "doodles", col: "sender_id" },
  { key: "songs", table: "songs", col: "sender_id" },
  { key: "games", table: "games", col: "created_by" },
  { key: "game_moves", table: "game_moves", col: "user_id" },
  { key: "focus_sessions", table: "focus_sessions", col: "user_id", order: "started_at" },
  { key: "voice_notes", table: "morning_voices", col: "sender_id" },
  { key: "videos", table: "videos", col: "sender_id" },
  { key: "answers", table: "prompt_responses", col: "user_id" },
  { key: "visits", table: "visits", col: "created_by" },
  // created_by covers your own packing list and never your partner's
  { key: "visit_items", table: "visit_items", col: "created_by" },
  { key: "visit_funds", table: "visit_funds", col: "created_by" },
  { key: "visit_fund_entries", table: "visit_fund_entries", col: "user_id" },
  // your own likes and dates only: never the partner's likes or prep ticks
  { key: "date_likes", table: "date_kit_likes", col: "user_id", order: "updated_at", tie: ["kit_id", "couple_id"] },
  { key: "own_dates", table: "date_kits", col: "created_by" },
  // bucket wishes only: other vault items were never part of this file
  { key: "wishes", table: "vault_items", col: "created_by", only: ["kind", "bucket"] },
  // the cities you put on the map, and your own city: never your partner's
  { key: "places", table: "places", col: "created_by" },
  { key: "home_city", table: "home_cities", col: "user_id", order: "updated_at", tie: ["couple_id"] },
];

/** Read through page() too, but not copied out as they are. */
export const LOOKUPS: Sort[] = [
  { table: "couple_members", col: "user_id", order: "joined_at", tie: ["couple_id"] },
  { table: "date_sessions", col: "couple_id" },
];

export function sortColumns(table: string): string[] {
  const s = [...SOURCES, ...LOOKUPS].find((x) => x.table === table);
  if (!s) throw new Error(`no sort for ${table}`);
  return [s.order ?? "created_at", ...(s.tie ?? ["id"])];
}

/** Past and planned date nights belong to the couple: exported as title and times only. */
const SESSION_FIELDS = ["title", "planned_at", "started_at", "finished_at", "cancelled_at", "created_at"];

const SAFETY_KEYS = ["blocks", "reports"] as const;
type SafetyKey = (typeof SAFETY_KEYS)[number];

export interface ExportRow { id: string; status: string }
export interface ExportDeps {
  getUserId: (jwt: string) => Promise<string | null>;
  /** Latest pending export for the user, or null. */
  findPending: (uid: string) => Promise<ExportRow | null>;
  /** Calls request_data_export() as the user. Throws Error("EXPORT_RATE_LIMITED") when blocked. */
  requestExport: (jwt: string) => Promise<ExportRow>;
  /** One page of rows (from..to inclusive) from a table where col = uid. */
  page: (
    table: string,
    col: string,
    uid: string,
    from: number,
    to: number,
    only?: [string, string],
  ) => Promise<Record<string, unknown>[]>;
  letterBodies: (letterIds: string[]) => Promise<Record<string, unknown>[]>;
  /** The caller's own blocks and sent reports (svc_export_safety): their tables are private. */
  safety: (uid: string) => Promise<Record<SafetyKey, Record<string, unknown>[]>>;
  upload: (path: string, body: string) => Promise<void>;
  sign: (bucket: string, path: string, seconds: number) => Promise<string | null>;
  /** svc_claim_data_export: false when another worker holds the row or it is no longer pending. */
  claim: (id: string) => Promise<boolean>;
  /** svc_finish_data_export: false when the row is no longer pending (cancelled meanwhile). */
  finish: (id: string, path: string, readyAt: string, expiresAt: string) => Promise<boolean>;
  removeFile: (path: string) => Promise<void>;
  /** Only changes a row that is still pending. */
  markFailed: (id: string) => Promise<void>;
  now?: () => number;
  byteBudget?: number;
}

const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type, apikey, x-client-info",
  "access-control-allow-methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "content-type": "application/json" } });

/** A Remember us? result holds both people's picks: keep only the caller's (as get_games does after an unpair). */
function ownPicks(row: Record<string, unknown>, uid: string) {
  const result = row.result as { picks?: Record<string, unknown> } | null | undefined;
  if (!result?.picks) return row;
  const picks = Object.fromEntries(Object.entries(result.picks).filter(([k]) => k === uid));
  return { ...row, result: { ...result, picks } };
}

/** percent_only_by is a user id and the target is hidden while percent only is on: export neither. */
function redact(table: string, row: Record<string, unknown>, uid: string) {
  if (table === "games") return ownPicks(row, uid);
  if (table === "date_sessions") return Object.fromEntries(SESSION_FIELDS.map((f) => [f, row[f] ?? null]));
  if (table !== "visit_funds") return row;
  const { percent_only_by, ...rest } = row;
  const hidden = percent_only_by != null;
  return { ...rest, percent_only: hidden, ...(hidden ? { target_minor: null } : {}) };
}

export async function collect(
  deps: ExportDeps,
  table: string,
  col: string,
  uid: string,
  maxBytes = EXPORT_BYTE_BUDGET,
  only?: [string, string],
) {
  const rows: Record<string, unknown>[] = [];
  let bytes = 2;
  if (bytes > maxBytes) return { rows, truncated: true, bytes: 0 };
  for (let from = 0; from < ROW_CAP; from += PAGE) {
    const got = await deps.page(table, col, uid, from, from + PAGE - 1, only);
    for (const raw of got) {
      const row = redact(table, raw, uid);
      if (rows.length >= ROW_CAP) return { rows, truncated: true, bytes };
      const rowBytes = jsonByteLength(row, 4) + 10;
      if (bytes + rowBytes > maxBytes) return { rows, truncated: true, bytes };
      rows.push(row);
      bytes += rowBytes;
    }
    if (got.length < PAGE) return { rows, truncated: false, bytes };
  }
  return { rows, truncated: true, bytes };
}

/** The one query every exported table goes through. */
// deno-lint-ignore no-explicit-any
export function pageFrom(db: any): ExportDeps["page"] {
  return async (table, col, uid, from, to, only) => {
    let q = db.from(table).select("*").eq(col, uid);
    if (only) q = q.eq(only[0], only[1]);
    for (const column of sortColumns(table)) q = q.order(column, { ascending: true });
    const { data, error } = await q.range(from, to);
    if (error) throw new Error(error.message);
    return (data ?? []) as Record<string, unknown>[];
  };
}

export async function handler(req: Request, deps: ExportDeps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const h = req.headers.get("Authorization") ?? "";
  const jwt = h.startsWith("Bearer ") ? h.slice(7) : "";
  const uid = jwt ? await deps.getUserId(jwt) : null;
  if (!uid) return json({ error: "unauthorized" }, 401);

  let row: ExportRow;
  try {
    row = (await deps.findPending(uid)) ?? (await deps.requestExport(jwt));
  } catch (e) {
    if ((e as Error).message.includes("EXPORT_RATE_LIMITED")) return json({ error: "EXPORT_RATE_LIMITED" }, 429);
    logger.error("export_request_failed", { error: (e as Error).message.slice(0, 200) });
    return json({ error: "internal" }, 500);
  }
  // One worker per export. A claim that fails leaves the row as it is.
  try {
    if (!(await deps.claim(row.id))) return json({ error: "EXPORT_RATE_LIMITED" }, 429);
  } catch (e) {
    logger.error("export_claim_failed", { error: (e as Error).message.slice(0, 200) });
    return json({ error: "internal" }, 500);
  }
  try {
    const now = (deps.now ?? Date.now)();
    const byteBudget = Math.max(0, Math.floor(deps.byteBudget ?? EXPORT_BYTE_BUDGET));
    let bytesUsed = EXPORT_ENVELOPE_RESERVE;
    const data: Record<string, unknown> = {};
    const truncated: string[] = [];
    const markTruncated = (key: string) => { if (!truncated.includes(key)) truncated.push(key); };
    for (const s of SOURCES) {
      const remaining = Math.max(0, byteBudget - bytesUsed);
      const r = await collect(deps, s.table, s.col, uid, remaining, s.only);
      data[s.key] = s.key === "profile" || s.key === "prefs" ? (r.rows[0] ?? null) : r.rows;
      bytesUsed += r.bytes;
      if (r.truncated) markTruncated(s.key);
    }
    // the caller's current couple only
    const member = (await deps.page("couple_members", "user_id", uid, 0, PAGE - 1)).find((m) => m.left_at == null);
    const sessions = typeof member?.couple_id === "string"
      ? await collect(deps, "date_sessions", "couple_id", member.couple_id, Math.max(0, byteBudget - bytesUsed))
      : { rows: [], truncated: false, bytes: 0 };
    data.date_nights = sessions.rows;
    bytesUsed += sessions.bytes;
    if (sessions.truncated) markTruncated("date_nights");
    const safety = await deps.safety(uid);
    for (const key of SAFETY_KEYS) {
      const rows: Record<string, unknown>[] = [];
      for (const row of safety[key]) {
        const rowBytes = jsonByteLength(row, 4) + 10;
        if (bytesUsed + rowBytes > byteBudget) { markTruncated(key); break; }
        rows.push(row);
        bytesUsed += rowBytes;
      }
      data[key] = rows;
    }
    const ids = (data.letters as Record<string, unknown>[]).map((l) => String(l.id));
    const bodies: Record<string, unknown>[] = [];
    let bodiesBytes = 2;
    for (let i = 0; i < ids.length; i += 50) {
      const batch = await deps.letterBodies(ids.slice(i, i + 50));
      for (const body of batch) {
        const rowBytes = jsonByteLength(body, 4) + 10;
        if (bytesUsed + bodiesBytes + rowBytes > byteBudget) {
          markTruncated("letter_bodies");
          break;
        }
        bodies.push(body);
        bodiesBytes += rowBytes;
      }
      if (truncated.includes("letter_bodies")) break;
    }
    bytesUsed += bodiesBytes;
    data.letter_bodies = bodies;
    let memoryUrlsTruncated = false;
    for (const m of (data.memories as Record<string, unknown>[]).slice(0, MEMORY_URL_CAP)) {
      if (typeof m.storage_path !== "string") continue;
      const signedUrl = await deps.sign("memories", m.storage_path, SIGN_SECONDS);
      const propertyBytes = encoder.encode(`,"signed_url":${JSON.stringify(signedUrl)}`).byteLength + 16;
      if (bytesUsed + propertyBytes > byteBudget) { memoryUrlsTruncated = true; break; }
      m.signed_url = signedUrl;
      bytesUsed += propertyBytes;
    }
    if ((data.memories as Record<string, unknown>[]).length > MEMORY_URL_CAP || memoryUrlsTruncated) markTruncated("memories");
    // Videos: a link to each file, without what the partner did with it (their reply, when they watched).
  let videoUrlsTruncated = false;
  for (const [i, v] of (data.videos as Record<string, unknown>[]).entries()) {
    for (const k of ["watched_at", "hearted_at", "answer", "removed_at"]) delete v[k];
    if (typeof v.storage_path !== "string" || v.gone_at || videoUrlsTruncated) continue;
    if (i >= MEMORY_URL_CAP) { videoUrlsTruncated = true; continue; }
    const signedUrl = await deps.sign("videos", v.storage_path, SIGN_SECONDS);
    const propertyBytes = encoder.encode(`,"signed_url":${JSON.stringify(signedUrl)}`).byteLength + 16;
    if (bytesUsed + propertyBytes > byteBudget) { videoUrlsTruncated = true; continue; }
    v.signed_url = signedUrl;
    bytesUsed += propertyBytes;
  }
  if (videoUrlsTruncated) markTruncated("videos");
  const expires = new Date(now + SIGN_SECONDS * 1000).toISOString();
    const readyAt = new Date(now).toISOString();
    const file = {
      app: "Farbeat",
      user_id: uid,
      exported_at: readyAt,
      note: "Only what you wrote or added. Your partner's private writing is not included.",
      truncated_tables: truncated,
      row_cap_per_table: ROW_CAP,
      ...data,
    };
    const removeOne = (): boolean => {
      const memories = data.memories as Record<string, unknown>[];
      const signed = memories.find((memory) => Object.hasOwn(memory, "signed_url"));
      if (signed) { delete signed.signed_url; markTruncated("memories"); return true; }
      for (const key of ["date_nights", ...SAFETY_KEYS, ...SOURCES.map((s) => s.key).reverse()]) {
        const rows = data[key];
        if (Array.isArray(rows) && rows.length) { rows.pop(); markTruncated(key); return true; }
      }
      if (bodies.length) { bodies.pop(); markTruncated("letter_bodies"); return true; }
      for (const key of ["prefs", "profile"]) {
        if (data[key] !== null) { data[key] = null; markTruncated(key); return true; }
      }
      return false;
    };
    let body = JSON.stringify(file, null, 2);
    while (encoder.encode(body).byteLength > byteBudget) {
      if (!removeOne()) throw new Error("EXPORT_BYTE_BUDGET_TOO_SMALL");
      file.truncated_tables = truncated;
      body = JSON.stringify(file, null, 2);
    }
    // one file per request, so a cancelled run can never remove a later run's file
    const path = `${uid}/farbeat-export-${readyAt.slice(0, 10)}-${row.id.slice(0, 8)}.json`;
    await deps.upload(path, body);
    if (!(await deps.finish(row.id, path, readyAt, expires))) {
      try {
        await deps.removeFile(path);
      } catch {
        logger.error("export_cancelled_remove_failed"); // the daily clean-up takes it after 7 days
      }
      return json({ error: "EXPORT_CANCELLED" }, 409);
    }
    const url = await deps.sign("exports", path, SIGN_SECONDS);
    if (!url) throw new Error("sign_failed");
    logger.info("export_ready");
    return json({ id: row.id, status: "ready", url, expires_at: expires, truncated });
  } catch (e) {
    logger.error("export_failed", { error: (e as Error).message.slice(0, 200) });
    try {
      await deps.markFailed(row.id);
    } catch { /* ignore */ }
    return json({ error: "internal" }, 500);
  }
}

if (import.meta.main) {
  const { serviceClient } = await import("../_shared/supabase.ts");
  // deno-lint-ignore no-import-prefix
  const { createClient } = await import("jsr:@supabase/supabase-js@2");
  const db = serviceClient();
  const ok = <T>(r: { data: T; error: { message: string } | null }): T => {
    if (r.error) throw new Error(r.error.message);
    return r.data;
  };
  Deno.serve((req) =>
    handler(req, {
      getUserId: async (jwt) => (await db.auth.getUser(jwt)).data.user?.id ?? null,
      findPending: async (uid) =>
        ok(
          await db.from("data_exports").select("id,status").eq("user_id", uid).eq("status", "pending")
            .order("requested_at", { ascending: false }).limit(1).maybeSingle(),
        ) as ExportRow | null,
      requestExport: async (jwt) => {
        const user = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
          global: { headers: { Authorization: `Bearer ${jwt}` } },
          auth: { persistSession: false, autoRefreshToken: false },
        });
        return ok(await user.rpc("request_data_export")) as ExportRow;
      },
      page: pageFrom(db),
      letterBodies: async (ids) =>
        (ok(await db.from("letter_bodies").select("*").in("letter_id", ids)) ?? []) as Record<string, unknown>[],
      safety: async (uid) =>
        ok(await db.rpc("svc_export_safety", { p_user: uid })) as Record<SafetyKey, Record<string, unknown>[]>,
      upload: async (p, body) => {
        const { error } = await db.storage.from("exports").upload(p, new Blob([body], { type: "application/json" }), {
          upsert: true,
          contentType: "application/json",
        });
        if (error) throw new Error(error.message);
      },
      sign: async (b, p, s) => (await db.storage.from(b).createSignedUrl(p, s)).data?.signedUrl ?? null,
      claim: async (id) => ok(await db.rpc("svc_claim_data_export", { p_id: id })) === true,
      finish: async (id, path, readyAt, expires) =>
        ok(await db.rpc("svc_finish_data_export", { p_id: id, p_path: path, p_ready: readyAt, p_expires: expires })) === true,
      removeFile: async (p) => {
        ok(await db.storage.from("exports").remove([p]));
      },
      markFailed: async (id) => {
        ok(await db.from("data_exports").update({ status: "failed" }).eq("id", id).eq("status", "pending"));
      },
    })
  );
}
