import { timingSafeEqual } from "./hmac.ts";

/** Constant-time compare of the Authorization header against an expected value. */
export function checkAuthorization(header: string | null, expected: string): boolean {
  if (!header) return false;
  return timingSafeEqual(header, expected);
}

/** Bearer check against a shared secret (cron). Fails closed when secret is unset. */
export function checkBearer(req: Request, secret: string | undefined): boolean {
  if (!secret) return false;
  return checkAuthorization(req.headers.get("Authorization"), `Bearer ${secret}`);
}
