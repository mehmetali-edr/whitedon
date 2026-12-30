// Card payment test, browser side: when the buttons show, and what a page hands to /pay-card.
// Pure: no window, no storage. The handover goes through sessionStorage, never the URL.
import { AED_PEG } from "../currency";
import { MAX_FILS, MIN_FILS, type Purpose } from "./model";

/** Payment pages are off in production unless GUEST_PAYMENTS=on; on in previews and locally unless =off. */
export function paymentsOn(env: { GUEST_PAYMENTS?: string; VERCEL_ENV?: string }) {
  if (env.GUEST_PAYMENTS === "on") return true;
  if (env.GUEST_PAYMENTS === "off") return false;
  return env.VERCEL_ENV !== "production";
}

/**
 * The demo controls (later steps, refunds, chargeback) on simulated payments: off in production unless
 * GUEST_DEMO_CONTROLS=on, on in previews and locally unless =off. Either way only the browser that
 * made the payment can use them (lib/payments/owner.ts).
 */
export function demoControlsOn(env: { GUEST_DEMO_CONTROLS?: string; VERCEL_ENV?: string }) {
  if (env.GUEST_DEMO_CONTROLS === "on") return true;
  if (env.GUEST_DEMO_CONTROLS === "off") return false;
  return env.VERCEL_ENV !== "production";
}

export type CardStatus = { enabled: boolean; campaigns: string[] };
/** A "Pay by card" button shows only when card payments are open, and on a campaign page only for a campaign they take. */
export const cardButtonVisible = (s: CardStatus | null, slug?: string) => !!s?.enabled && (slug === undefined || s.campaigns.includes(slug));

export const PREFILL_KEY = "whitedon-card-prefill";
export const PREFILL_TTL_SECS = 30 * 60;
/** The peg in basis points of a dirham per dollar (3.6725 → 36725), so the conversion stays in whole numbers. */
export const PEG_BP = 36725;
if (PEG_BP !== Math.round(AED_PEG * 10000)) throw new Error("PEG_BP is out of step with AED_PEG");

/** US cents to fils at the fixed peg, rounded to the nearest fils. */
export const usdCentsToFils = (cents: number) => Math.round((cents * PEG_BP) / 10000);

export const SOURCES = ["calculator", "wallet", "campaign", "sadaqah", "home"] as const;
export type Source = (typeof SOURCES)[number];
export type Prefill = { slug?: string; purpose: Purpose; fils?: number; usdCents?: number; from: Source; at: number };

/** What to hand over: a purpose always, an amount only when it is a whole, positive number of cents. */
export function makePrefill(purpose: Purpose, from: Prefill["from"], usdCents: number | null, now: number, slug?: string): Prefill {
  const ok = usdCents !== null && Number.isInteger(usdCents) && usdCents > 0;
  const base = {purpose, from, at: now, ...(slug ? {slug} : {})};
  return ok ? { ...base, usdCents, fils: usdCentsToFils(usdCents) } : base;
}

/** Read a handover once: anything malformed, too old or from the future is ignored. */
export function readPrefill(raw: string | null, now: number): Prefill | null {
  if (!raw) return null;
  let p: unknown;
  try { p = JSON.parse(raw); } catch (e) { if (e instanceof SyntaxError) return null; throw e; }
  if (!p || typeof p !== "object") return null;
  const o = p as Record<string, unknown>;
  if (o.purpose !== "zakat" && o.purpose !== "sadaqah") return null;
  if (typeof o.from !== "string" || !(SOURCES as readonly string[]).includes(o.from)) return null;
  if (typeof o.at !== "number" || o.at > now + 60 || now - o.at > PREFILL_TTL_SECS) return null;
  const out: Prefill = { purpose: o.purpose, from: o.from as Source, at: o.at };
  if (typeof o.slug === "string" && /^[a-z0-9-]{1,120}$/.test(o.slug)) out.slug = o.slug;
  if (typeof o.usdCents === "number" && Number.isInteger(o.usdCents) && o.usdCents > 0) {
    out.usdCents = o.usdCents;
    out.fils = usdCentsToFils(o.usdCents);
  }
  return out;
}

/** "AED 1,234.50" in the field's own format (no symbol, no thousands separator). */
export const filsField = (f: number) => (f / 100).toFixed(2);
/** Whether a handed-over amount fits this test's limits. */
export const inLimits = (f: number) => f >= MIN_FILS && f <= MAX_FILS;
