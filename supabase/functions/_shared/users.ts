const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(s: unknown): s is string {
  return typeof s === "string" && UUID.test(s);
}

// deno-lint-ignore no-explicit-any
export function collectUserIds(event: any): string[] {
  const raw: unknown[] = [
    event?.app_user_id,
    event?.original_app_user_id,
    ...(Array.isArray(event?.transferred_from) ? event.transferred_from : []),
    ...(Array.isArray(event?.transferred_to) ? event.transferred_to : []),
  ];
  const out = new Set<string>();
  for (const r of raw) if (isUuid(r)) out.add(r.toLowerCase());
  return [...out];
}
