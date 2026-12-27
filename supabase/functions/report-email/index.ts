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
      "Fill in handled_at when you are done.",
  );
  const total = reports[0].open_total;
  if (total > reports.length) parts.push(`Open reports in total: ${total}`);
  return { subject, text: parts.join("\n\n") };
}

// Only a name or code: an SMTP answer can carry anything.
const errorName = (e: unknown) => (e as { code?: string }).code ?? (e as Error).name;

export async function handler(req: Request, deps: ReportEmailDeps): Promise<Response> {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!checkBearer(req, deps.env("CRON_SECRET"))) return json({ error: "unauthorized" }, 401);
  if (!deps.env("REPORT_EMAIL_PASSWORD")?.trim()) return json({ error: "not_configured" }, 503);

  const { data, error } = await deps.db.rpc("svc_claim_report_emails", {});
  if (error) {
    logger.error("report_email_claim_failed");
    return json({ error: "internal" }, 500);
  }
  const reports = (Array.isArray(data) ? data : []) as Report[];
  if (!reports.length) return json({ sent: 0 });

  try {
    await deps.send(compose(reports));
  } catch (e) {
    logger.error("report_email_send_failed", { reports: reports.length, error: errorName(e) });
    return json({ error: "send_failed" }, 502);
  }
  const done = await deps.db.rpc("svc_finish_report_emails", { p_ids: reports.map((x) => x.id) });
  if (done.error) logger.warn("report_email_finish_failed");
  logger.info("report_email_sent", { reports: reports.length });
  return json({ sent: reports.length });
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
  Deno.serve((req) => handler(req, { env, db, send }));
}
