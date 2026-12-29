// Tracking links a giver can send to family (pure parts, unit-tested; storage in shareLinksServer.ts).
//
// - The public link is /track/<receipt>: it shows exactly what the public track page shows. A quiet
//   gift there has no amount and no wallet.
// - A private link adds ?t=<token>. Only the giver (signed in with the gift's wallet) can make one, for a
//   chosen number of days, and can revoke it. It shows the amount of a quiet gift, never the wallet.
//   The server keeps only the token's SHA-256, so a stored record cannot be turned back into a link,
//   and a receipt address or a short reference alone opens nothing private.
import { createHash, randomBytes } from "node:crypto";

export const MAX_DAYS = 90;
export const DEFAULT_DAYS = 30;

export type ShareRecord = { receipt: string; donor: string; createdAt: number; expiresAt: number; revoked?: number };
export type ShareCheck = { ok: true; rec: ShareRecord } | { ok: false; reason: "unknown" | "expired" | "revoked" | "other gift" };

/** 32 random bytes, base64url: 43 characters, never guessable. */
export const newToken = () => randomBytes(32).toString("base64url");
export const tokenHash = (token: string) => createHash("sha256").update("whitedon-share|" + token).digest("hex");
/** A token has the exact shape newToken() makes; anything else is refused before any lookup. */
export const validToken = (t: unknown): t is string => typeof t === "string" && /^[A-Za-z0-9_-]{43}$/.test(t);

export function shareDays(d: unknown): number {
  const n = Math.floor(Number(d));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, MAX_DAYS) : DEFAULT_DAYS;
}

export function checkShare(rec: ShareRecord | null, receipt: string, nowSec: number): ShareCheck {
  if (!rec) return { ok: false, reason: "unknown" };
  if (rec.receipt !== receipt) return { ok: false, reason: "other gift" };
  if (rec.revoked) return { ok: false, reason: "revoked" };
  if (nowSec >= rec.expiresAt) return { ok: false, reason: "expired" };
  return { ok: true, rec };
}

/** The WhatsApp message: no amount and no wallet, ever (the link page shows what it may). */
export function shareText(title: string, url: string, quiet: boolean) {
  return quiet
    ? `A gift to "${title}" on WhiteDon. You can follow where it goes, step by step: ${url}`
    : `I gave to "${title}" on WhiteDon. You can follow where it goes, step by step: ${url}`;
}
export const whatsappUrl = (text: string) => "https://wa.me/?text=" + encodeURIComponent(text);
