// Cleans what Sentry is about to receive: ids, emails, invite codes and address queries.
const ADDRESS_QUERY = /((?:\b(?:https?|wss?|farbeat):\/\/|(?<![\w.])\/(?=[\w([?#]))[^\s<>?#]*)[?#][^\s<>]*/gi;
const EMAIL = /[\w.+%-]+(?:@|%40)[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?!png\b|jpe?g\b)[a-z]{2,}/gi;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const INVITE = /(\/i\/)(?!\[)[^\s/?#"'<>)]+/g;

// The SDK's own fields: source maps, tracing and update ids must stay as they are.
const KEEP = new Set(['debug_meta', 'sdk', 'sdkProcessingMetadata', 'event_id', 'trace_id', 'span_id', 'parent_span_id', 'segment_id', 'release', 'dist', 'ota_updates', 'expo.updates.update_id']);
const DROP = /^(http|url)\.(query|fragment)$/;
const MAX_DEPTH = 20;

const cleanText = (s: string) => s.replace(ADDRESS_QUERY, '$1').replace(INVITE, '$1<code>').replace(EMAIL, '<email>').replace(UUID, '<id>');

function walk(v: unknown, key: string, parent: string, seen: Set<object>, depth: number): unknown {
  if (typeof v === 'string' || v instanceof String) return cleanText(String(v));
  if (!v || typeof v !== 'object') return v;
  if (seen.has(v)) return '<cycle>';
  if (depth >= MAX_DEPTH) return '<deep>';
  seen.add(v);
  let out: unknown;
  const json = (v as { toJSON?: unknown }).toJSON;
  if (typeof json === 'function') out = walk(json.call(v), key, parent, seen, depth + 1);
  else if (Array.isArray(v)) out = v.map((x) => walk(x, key, parent, seen, depth + 1));
  else {
    const o: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) {
      if (DROP.test(k)) continue;
      // user.id is Sentry's random install id (the app never sets a user).
      const keep = KEEP.has(k) || (key === 'user' && k === 'id') || (key === 'frames' && (k === 'filename' || k === 'abs_path'));
      o[k.replace(UUID, '<id>')] = keep ? x : walk(x, k, key, seen, depth + 1);
    }
    out = o;
  }
  seen.delete(v);
  return out;
}

/** A cleaned copy, or null when cleaning failed: the item is then dropped, never sent as it was. */
export function scrub<T>(value: T): T | null {
  try {
    return walk(value, '', '', new Set(), 0) as T;
  } catch {
    return null;
  }
}

/** Feedback skips beforeSend. What the person typed (and chose to give) stays; the rest is cleaned. */
export function scrubFeedback<T extends { type?: string; contexts?: { feedback?: object } }>(event: T): T | null {
  if (event.type !== 'feedback') return event;
  const clean = scrub(event);
  const typed = event.contexts?.feedback as Record<string, unknown> | undefined;
  const out = clean?.contexts?.feedback as Record<string, unknown> | undefined;
  if (typed && out) for (const k of ['message', 'contact_email', 'name']) if (k in typed) out[k] = typed[k];
  return clean;
}

// A span cannot be dropped (the SDK would send the original), so a failed one is emptied.
export function scrubSpan<T extends object>(span: T): T {
  const clean = scrub(span);
  if (clean) return clean;
  const { span_id, trace_id, parent_span_id, start_timestamp, timestamp } = span as Record<string, unknown>;
  return { span_id, trace_id, parent_span_id, start_timestamp, timestamp, data: {} } as T;
}
