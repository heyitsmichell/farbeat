import { checkBearer } from "../_shared/auth.ts";
import { logger } from "../_shared/log.ts";
import type { Rpc } from "../_shared/reconcile.ts";

const ADDRESS = "farbeat.app@gmail.com";
const ANSWER_MS = 30 * 86_400_000;
const KINDS: Record<string, string> = {
  person: "A person",
  letter: "A letter",
  voice: "A voice note",
  doodle: "A doodle",
  memory: "A memory",
  video: "A little video",
};
const REASONS: Record<string, string> = {
  hurtful: "Hurtful",
  intimate: "Too intimate",
  minor: "About a minor",
  other: "Something else",
};

export interface Mail { subject: string; text: string }
export interface ReportEmailDeps {
  env: (k: string) => string | undefined;
  db: Rpc;
  send: (mail: Mail) => Promise<unknown>;
  storage: EvidenceStorage;
}
export interface EvidenceStorage {
  from(bucket: string): {
    copy(from: string, to: string, opts: { destinationBucket: string }): PromiseLike<{ error: unknown }>;
  };
}
interface Claim {
  id: string;
  bucket: string;
  object_path: string;
}
interface Report {
  id: string;
  kind: string;
  reason: string | null;
  created_at: string;
  reminder: boolean;
  open_total: number;
}

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

const when = (ms: number) => `${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC`;

function compose(reports: Report[]): Mail {
  const fresh = reports.filter((r) => !r.reminder);
  const old = reports.filter((r) => r.reminder);
  const subject = reports.some((r) => r.reason === "minor")
    ? "Urgent: Farbeat report about a minor"
    : fresh.length === 1
    ? "Farbeat: a new report"
    : fresh.length > 1
    ? `Farbeat: ${fresh.length} new reports`
    : old.length === 1
    ? "Farbeat: a report is still open"
    : `Farbeat: ${old.length} reports are still open`;

  const block = (r: Report) => {
    const at = Date.parse(r.created_at);
    return [
      `What: ${KINDS[r.kind] ?? "Something new"}`,
      `Reason: ${r.reason === null ? "No reason given" : REASONS[r.reason] ?? "Something else"}`,
      `When: ${when(at)}`,
      `Please answer before ${when(at + ANSWER_MS)}`,
      `Report id: ${r.id}`,
    ].join("\n");
  };
  const parts = fresh.map(block);
  if (old.length) parts.push("Still open", ...old.map(block));
  parts.push(
    "How to look: open Supabase, Table Editor, schema private, table reports, and find the id.\n" +
      "Fill in handled_at when you are done.\n" +
      "A reported file is copied to Storage, bucket evidence, in the folder named after the report id.",
  );
  const total = reports[0].open_total;
  if (total > reports.length) parts.push(`Open reports in total: ${total}`);
  return { subject, text: parts.join("\n\n") };
}

interface StorageAlert { alert: "warning" | "paused"; used_mb: number; pause_mb: number }

function composeStorage(a: StorageAlert): Mail {
  const uses = `Farbeat uses ${a.used_mb} MB of the 1,024 MB in the free Supabase plan`;
  return a.alert === "paused"
    ? {
      subject: "Farbeat: sending videos is paused",
      text: `${uses}, so sending videos is paused. People can still watch the videos they have. Sending starts again by itself when there is room, or after you upgrade the plan and raise the limits in private.storage_watch.`,
    }
    : {
      subject: "Farbeat: file storage is filling up",
      text: `${uses}. At ${a.pause_mb} MB, sending videos pauses by itself. Everything else keeps working. To make room, upgrade the plan, or wait until old videos are cleaned up.`,
    };
}

// Only a name or code: an SMTP answer can carry anything.
const errorName = (e: unknown) => (e as { code?: string }).code ?? (e as Error).name;

const alreadyExists = (e: unknown) => {
  const x = e as { status?: number; statusCode?: string; error?: string; message?: string };
  return x.status === 409 || x.statusCode === "409" || x.error === "Duplicate" || /already exists/i.test(x.message ?? "");
};

/** Copies reported files to the private evidence bucket. Never throws; paths and ids are never logged. */
async function keepEvidence(deps: ReportEmailDeps): Promise<number> {
  let kept = 0, failed = 0;
  try {
    const { data, error } = await deps.db.rpc("svc_claim_evidence", {});
    if (error) {
      logger.error("evidence_claim_failed");
      return 0;
    }
    for (const c of (Array.isArray(data) ? data : []) as Claim[]) {
      try {
        const path = `${c.id}/${c.object_path.split("/").pop()}`;
        const copy = await deps.storage.from(c.bucket).copy(c.object_path, path, { destinationBucket: "evidence" });
        if (copy.error && !alreadyExists(copy.error)) {
          failed++;
          continue;
        }
        const done = await deps.db.rpc("svc_finish_evidence", { p_id: c.id, p_path: path });
        if (done.error) failed++;
        else kept++;
      } catch {
        failed++;
      }
    }
  } catch {
    logger.error("evidence_claim_failed");
  }
  if (failed) logger.error("evidence_copy_failed", { files: failed });
  if (kept) logger.info("evidence_kept", { files: kept });
  return kept;
}

export async function handler(req: Request, deps: ReportEmailDeps): Promise<Response> {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!checkBearer(req, deps.env("CRON_SECRET"))) return json({ error: "unauthorized" }, 401);
  // Proof is kept even when email is not set up.
  const kept = await keepEvidence(deps);
  if (!deps.env("REPORT_EMAIL_PASSWORD")?.trim()) return json({ error: "not_configured" }, 503);

  // One part failing must not stop the other.
  const reports = await sendReports(deps);
  const storage = await sendStorage(deps);
  const failed = [reports.failed, storage.failed];
  return json({ sent: reports.sent, storage: storage.alert, ...(kept ? { kept } : {}) }, failed.includes(502) ? 502 : failed.includes(500) ? 500 : 200);
}

async function sendReports(deps: ReportEmailDeps): Promise<{ sent: number; failed?: 500 | 502 }> {
  const { data, error } = await deps.db.rpc("svc_claim_report_emails", {});
  if (error) {
    logger.error("report_email_claim_failed");
    return { sent: 0, failed: 500 };
  }
  const reports = (Array.isArray(data) ? data : []) as Report[];
  if (!reports.length) return { sent: 0 };
  try {
    await deps.send(compose(reports));
  } catch (e) {
    logger.error("report_email_send_failed", { reports: reports.length, error: errorName(e) });
    return { sent: 0, failed: 502 };
  }
  const done = await deps.db.rpc("svc_finish_report_emails", { p_ids: reports.map((x) => x.id) });
  if (done.error) logger.warn("report_email_finish_failed");
  logger.info("report_email_sent", { reports: reports.length });
  return { sent: reports.length };
}

async function sendStorage(deps: ReportEmailDeps): Promise<{ alert: string | null; failed?: 500 | 502 }> {
  const { data, error } = await deps.db.rpc("svc_claim_storage_alert", {});
  if (error) {
    logger.error("storage_email_claim_failed");
    return { alert: null, failed: 500 };
  }
  const found = (Array.isArray(data) ? data[0] : undefined) as StorageAlert | undefined;
  if (!found) return { alert: null };
  try {
    await deps.send(composeStorage(found));
  } catch (e) {
    logger.error("storage_email_send_failed", { error: errorName(e) });
    return { alert: null, failed: 502 };
  }
  const done = await deps.db.rpc("svc_finish_storage_alert", { p_alert: found.alert });
  if (done.error) logger.warn("storage_email_finish_failed");
  logger.info("storage_email_sent", { alert: found.alert });
  return { alert: found.alert };
}

if (import.meta.main) {
  const { serviceClient } = await import("../_shared/supabase.ts");
  const { default: nodemailer } = await import("npm:nodemailer@10.4.1");
  const db = serviceClient();
  const env = (k: string) => Deno.env.get(k);
  const send = (mail: Mail) =>
    nodemailer.createTransport({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: { user: ADDRESS, pass: (env("REPORT_EMAIL_PASSWORD") ?? "").replace(/\s/g, "") },
      dnsTimeout: 2000,
      connectionTimeout: 3000,
      greetingTimeout: 3000,
      socketTimeout: 4000,
      disableFileAccess: true,
      disableUrlAccess: true,
    }).sendMail({ from: ADDRESS, to: ADDRESS, ...mail });
  Deno.serve((req) => handler(req, { env, db, send, storage: db.storage }));
}
