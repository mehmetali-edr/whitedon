// Who made a test payment: a random token in an httpOnly cookie, kept as a hash on the record.
// Only that browser can use the payment's demo controls (later steps, refunds) and answer its
// simulated page, so a shared link lets others follow the payment but never move it.
import { createHash, randomBytes } from "node:crypto";

export const OWNER_COOKIE = "wd-pay-owner";
export const OWNER_MAX_AGE = 30 * 24 * 3600;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

export const newOwnerToken = () => randomBytes(32).toString("base64url");
export const ownerHashOf = (token: string) => createHash("sha256").update("whitedon-pay-owner|" + token).digest("base64url");

/** The owner token from a Cookie header, or null when there is none or it is malformed. */
export function ownerToken(cookieHeader: string | null): string | null {
  for (const part of (cookieHeader ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === OWNER_COOKIE) { const t = v.join("="); return TOKEN.test(t) ? t : null; }
  }
  return null;
}
/** A record without an owner (made before owners were kept) belongs to nobody. */
export const isOwner = (r: { ownerHash?: string }, token: string | null) => !!r.ownerHash && !!token && ownerHashOf(token) === r.ownerHash;

export function ownerCookie(token: string, secure: boolean) {
  return `${OWNER_COOKIE}=${token}; Path=/api/payments; Max-Age=${OWNER_MAX_AGE}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
}
