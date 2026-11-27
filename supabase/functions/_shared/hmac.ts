const enc = new TextEncoder();

export function timingSafeEqual(a: string, b: string): boolean {
  const x = enc.encode(a), y = enc.encode(b);
  let diff = x.length ^ y.length;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

export function toHex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function hmacSha256Hex(secret: string, msg: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return toHex(await crypto.subtle.sign("HMAC", key, enc.encode(msg)));
}

export function parseSignatureHeader(h: string | null): { t: number; v1: string[] } | null {
  if (!h) return null;
  let t: number | null = null;
  const v1: string[] = [];
  for (const part of h.split(",")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const k = part.slice(0, i).trim(), v = part.slice(i + 1).trim();
    if (k === "t" && /^\d+$/.test(v)) t = Number(v);
    else if (k === "v1" && v) v1.push(v.toLowerCase());
  }
  if (t === null || v1.length === 0) return null;
  return { t, v1 };
}

export const TOLERANCE_SECONDS = 300;

export async function verifySignature(
  secret: string,
  header: string | null,
  rawBody: string,
  now: () => number = () => Date.now(),
  toleranceSeconds = TOLERANCE_SECONDS,
): Promise<boolean> {
  const p = parseSignatureHeader(header);
  if (!p) return false;
  if (Math.abs(now() / 1000 - p.t) > toleranceSeconds) return false;
  const expected = await hmacSha256Hex(secret, `${p.t}.${rawBody}`);
  let ok = false;
  for (const c of p.v1) ok = timingSafeEqual(c, expected) || ok;
  return ok;
}
