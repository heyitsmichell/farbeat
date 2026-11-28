import type { FetchFn } from "./revenuecat.ts";
import { logger } from "./log.ts";

const b64url = (b: ArrayBuffer | Uint8Array | string) => {
  const u = typeof b === "string" ? new TextEncoder().encode(b) : new Uint8Array(b);
  let s = "";
  for (const c of u) s += String.fromCharCode(c);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

/** Accept PEM text with real newlines or with literal "\n" sequences (common in env vars). */
export function normalizePem(p8: string): string {
  return p8.replace(/\\n/g, "\n").trim();
}

export async function makeApnsJwt(keyId: string, teamId: string, p8: string, nowSec: number): Promise<string> {
  const der = Uint8Array.from(atob(normalizePem(p8).replace(/-----[^-]+-----/g, "").replace(/\s+/g, "")), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const head = b64url(JSON.stringify({ alg: "ES256", kid: keyId, typ: "JWT" }));
  const body = b64url(JSON.stringify({ iss: teamId, iat: nowSec }));
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(`${head}.${body}`));
  return `${head}.${body}.${b64url(sig)}`;
}

// APNs accepts a provider token for up to 60 minutes and rejects re-signing more than once per
// 20 minutes, so reuse one for ~50 minutes per (keyId, teamId).
const JWT_TTL_SEC = 50 * 60;
const jwtCache = new Map<string, { jwt: string; iat: number }>();

export async function getApnsJwt(keyId: string, teamId: string, p8: string, nowSec: number): Promise<string> {
  const k = `${keyId}:${teamId}`;
  const hit = jwtCache.get(k);
  if (hit && nowSec - hit.iat < JWT_TTL_SEC && nowSec >= hit.iat) return hit.jwt;
  const jwt = await makeApnsJwt(keyId, teamId, p8, nowSec);
  jwtCache.set(k, { jwt, iat: nowSec });
  return jwt;
}

/** Test helper. */
export function clearApnsJwtCache() {
  jwtCache.clear();
}

/** APNs device tokens are hex strings (currently 64 chars, allow up to 200). */
export const isValidApnsToken = (t: string) => /^[0-9a-fA-F]{64,200}$/.test(t);

export interface ApnsResult {
  ok: boolean;
  /** HTTP status, or 0 when the token was skipped as invalid. */
  status: number;
  skipped?: boolean;
}

export function buildLiveActivityPayload(data: Record<string, unknown>, nowSec: number) {
  const name = String(data.name ?? "VisitCountdown");
  const props = typeof data.props === "string" ? data.props : JSON.stringify(data.props ?? {});
  const event = data.event === "update" || data.event === "end" ? data.event : "start";
  return {
    aps: {
      timestamp: nowSec,
      event,
      "content-state": { name, props },
      ...(event === "start" ? { "attributes-type": String(data.attributes_type ?? "LiveActivityAttributes"), attributes: {}, alert: data.alert ?? undefined } : {}),
    },
  };
}

export async function sendLiveActivity(
  token: string,
  data: Record<string, unknown>,
  cfg: { keyId: string; teamId: string; p8: string; bundleId: string; production?: boolean },
  f: FetchFn = fetch,
  nowSec = Math.floor(Date.now() / 1000),
): Promise<ApnsResult> {
  if (!isValidApnsToken(token)) {
    logger.warn("apns_invalid_token_skipped");
    return { ok: false, status: 0, skipped: true };
  }
  const jwt = await getApnsJwt(cfg.keyId, cfg.teamId, cfg.p8, nowSec);
  const host = cfg.production === false ? "api.sandbox.push.apple.com" : "api.push.apple.com";
  const res = await f(`https://${host}/3/device/${token}`, {
    method: "POST",
    headers: {
      authorization: `bearer ${jwt}`,
      "apns-push-type": "liveactivity",
      "apns-topic": `${cfg.bundleId}.push-type.liveactivity`,
      "apns-priority": "10",
      "content-type": "application/json",
    },
    body: JSON.stringify(buildLiveActivityPayload(data, nowSec)),
    signal: AbortSignal.timeout(10_000),
  });
  await res.body?.cancel();
  if (!res.ok) logger.warn("apns_http", { status: res.status });
  return { ok: res.ok, status: res.status };
}
