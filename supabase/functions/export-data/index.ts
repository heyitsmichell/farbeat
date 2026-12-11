import { logger } from "../_shared/log.ts";

export const ROW_CAP = 20_000;
export const PAGE = 1000;
export const SIGN_SECONDS = 7 * 24 * 3600;
const MEMORY_URL_CAP = 500;

/** key, table, and the column holding the caller's id. Only rows the caller wrote or owns. */
export const SOURCES: { key: string; table: string; col: string }[] = [
  { key: "profile", table: "profiles", col: "id" },
  { key: "prefs", table: "user_prefs", col: "user_id" },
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
  { key: "focus_sessions", table: "focus_sessions", col: "user_id" },
  { key: "voice_notes", table: "morning_voices", col: "sender_id" },
  { key: "answers", table: "prompt_responses", col: "user_id" },
];

export interface ExportRow { id: string; status: string }
export interface ExportDeps {
  getUserId: (jwt: string) => Promise<string | null>;
  /** Latest pending export for the user, or null. */
  findPending: (uid: string) => Promise<ExportRow | null>;
  /** Calls request_data_export() as the user. Throws Error("EXPORT_RATE_LIMITED") when blocked. */
  requestExport: (jwt: string) => Promise<ExportRow>;
  /** One page of rows (from..to inclusive) from a table where col = uid. */
  page: (table: string, col: string, uid: string, from: number, to: number) => Promise<Record<string, unknown>[]>;
  letterBodies: (letterIds: string[]) => Promise<Record<string, unknown>[]>;
  upload: (path: string, body: string) => Promise<void>;
  sign: (bucket: string, path: string, seconds: number) => Promise<string | null>;
  markReady: (id: string, path: string, readyAt: string, expiresAt: string) => Promise<void>;
  markFailed: (id: string) => Promise<void>;
  now?: () => number;
}

const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type, apikey, x-client-info",
  "access-control-allow-methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "content-type": "application/json" } });

export async function collect(deps: ExportDeps, table: string, col: string, uid: string) {
  const rows: Record<string, unknown>[] = [];
  for (let from = 0; from < ROW_CAP; from += PAGE) {
    const got = await deps.page(table, col, uid, from, from + PAGE - 1);
    rows.push(...got);
    if (got.length < PAGE) return { rows, truncated: false };
  }
  return { rows: rows.slice(0, ROW_CAP), truncated: true };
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
  try {
    const now = (deps.now ?? Date.now)();
    const data: Record<string, unknown> = {};
    const truncated: string[] = [];
    for (const s of SOURCES) {
      const r = await collect(deps, s.table, s.col, uid);
      data[s.key] = s.key === "profile" || s.key === "prefs" ? (r.rows[0] ?? null) : r.rows;
      if (r.truncated) truncated.push(s.key);
    }
    const ids = (data.letters as Record<string, unknown>[]).map((l) => String(l.id));
    const bodies: Record<string, unknown>[] = [];
    for (let i = 0; i < ids.length; i += 200) bodies.push(...(await deps.letterBodies(ids.slice(i, i + 200))));
    data.letter_bodies = bodies;
    for (const m of (data.memories as Record<string, unknown>[]).slice(0, MEMORY_URL_CAP)) {
      if (typeof m.storage_path === "string") m.signed_url = await deps.sign("memories", m.storage_path, SIGN_SECONDS);
    }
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
    const path = `${uid}/farbeat-export-${readyAt.slice(0, 10)}.json`;
    await deps.upload(path, JSON.stringify(file, null, 2));
    await deps.markReady(row.id, path, readyAt, expires);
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
      page: async (t, c, uid, from, to) =>
        (ok(
          // Single-row tables (profiles, user_prefs) have no created_at to sort by: sort by the filter column.
          await db.from(t).select("*").eq(c, uid).order(t === "profiles" || t === "user_prefs" ? c : "created_at", { ascending: true }).range(from, to),
        ) ?? []) as Record<string, unknown>[],
      letterBodies: async (ids) =>
        (ok(await db.from("letter_bodies").select("*").in("letter_id", ids)) ?? []) as Record<string, unknown>[],
      upload: async (p, body) => {
        const { error } = await db.storage.from("exports").upload(p, new Blob([body], { type: "application/json" }), {
          upsert: true,
          contentType: "application/json",
        });
        if (error) throw new Error(error.message);
      },
      sign: async (b, p, s) => (await db.storage.from(b).createSignedUrl(p, s)).data?.signedUrl ?? null,
      markReady: async (id, path, readyAt, expires) => {
        ok(await db.from("data_exports").update({ status: "ready", path, ready_at: readyAt, expires_at: expires }).eq("id", id));
      },
      markFailed: async (id) => {
        ok(await db.from("data_exports").update({ status: "failed" }).eq("id", id));
      },
    })
  );
}
