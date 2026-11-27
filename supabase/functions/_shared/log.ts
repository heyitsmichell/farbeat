export type Level = "info" | "warn" | "error";
export function log(level: Level, msg: string, fields: Record<string, string | number | boolean | null | undefined> = {}) {
  // Callers must only pass non-sensitive scalars (event id/type, counts). Never secrets or payloads.
  const line = JSON.stringify({ ts: new Date().toISOString(), level, msg, ...fields });
  if (level === "error") console.error(line);
  else console.log(line);
}
export const logger = {
  info: (m: string, f?: Record<string, string | number | boolean | null | undefined>) => log("info", m, f),
  warn: (m: string, f?: Record<string, string | number | boolean | null | undefined>) => log("warn", m, f),
  error: (m: string, f?: Record<string, string | number | boolean | null | undefined>) => log("error", m, f),
};
