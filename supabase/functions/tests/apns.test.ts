import { assert, assertEquals } from "@std/assert";
import { clearApnsJwtCache, getApnsJwt, isValidApnsToken, sendLiveActivity } from "../_shared/apns.ts";

async function makePem(): Promise<string> {
  const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]);
  const der = new Uint8Array(await crypto.subtle.exportKey("pkcs8", kp.privateKey));
  let s = "";
  for (const c of der) s += String.fromCharCode(c);
  return `-----BEGIN PRIVATE KEY-----\n${btoa(s)}\n-----END PRIVATE KEY-----`;
}

Deno.test("apns JWT is cached across sends, escaped-newline PEM works, invalid token skipped", async () => {
  clearApnsJwtCache();
  const pem = (await makePem()).replaceAll("\n", "\\n");
  const cfg = { keyId: "K1", teamId: "T1", p8: pem, bundleId: "app.x" };
  const auths: string[] = [];
  let signal: AbortSignal | null | undefined;
  const f = (_u: string, init?: RequestInit) => {
    auths.push((init!.headers as Record<string, string>).authorization);
    signal = init?.signal;
    return Promise.resolve(new Response(null, { status: 200 }));
  };
  const tok = "a".repeat(64);
  const r1 = await sendLiveActivity(tok, {}, cfg, f, 1000);
  const r2 = await sendLiveActivity(tok, {}, cfg, f, 1100);
  assert(r1.ok && r2.ok);
  assertEquals(auths[0], auths[1]);
  assert(signal instanceof AbortSignal);
  const j3 = await getApnsJwt("K1", "T1", pem, 1000 + 3001);
  assert(`bearer ${j3}` !== auths[0]);
  const before = auths.length;
  const bad = await sendLiveActivity("../evil?x=1", {}, cfg, f, 1200);
  assertEquals([bad.ok, bad.skipped], [false, true]);
  assertEquals(auths.length, before);
  assert(isValidApnsToken("0f".repeat(32)) && !isValidApnsToken("zz") && !isValidApnsToken("a".repeat(201)));
});
