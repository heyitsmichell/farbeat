import type { FetchFn } from "./revenuecat.ts";

const b64url = (b: ArrayBuffer | Uint8Array | string) => {
  const u = typeof b === "string" ? new TextEncoder().encode(b) : new Uint8Array(b);
  let s = "";
  for (const c of u) s += String.fromCharCode(c);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

export async function makeApnsJwt(keyId: string, teamId: string, p8: string, nowSec: number): Promise<string> {
  const der = Uint8Array.from(atob(p8.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "")), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const head = b64url(JSON.stringify({ alg: "ES256", kid: keyId, typ: "JWT" }));
  const body = b64url(JSON.stringify({ iss: teamId, iat: nowSec }));
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(`${head}.${body}`));
  return `${head}.${body}.${b64url(sig)}`;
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
): Promise<boolean> {
  const jwt = await makeApnsJwt(cfg.keyId, cfg.teamId, cfg.p8, nowSec);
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
  });
  await res.body?.cancel();
  return res.ok;
}
