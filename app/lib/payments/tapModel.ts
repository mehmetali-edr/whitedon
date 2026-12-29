// Tap Payments (test mode only): the pure parts, unit-tested. Server code is in ./tap.ts.
//
// Docs (developers.tap.company, read 2026-12-29): POST /v2/charges with amount in major units,
// GET /v2/charges/{id}; statuses INITIATED, CAPTURED, DECLINED, CANCELLED, ABANDONED, FAILED,
// RESTRICTED, VOID, TIMEDOUT, UNKNOWN; webhook header "hashstring" = hex HMAC-SHA256 with the secret
// key over x_id…x_amount…x_currency…x_gateway_reference…x_payment_reference…x_status…x_created.
import { createHmac, timingSafeEqual } from "node:crypto";
import type { ProviderOrder } from "./model";

export const TAP_OUTLET = "tap-test";
export const TAP_EXPIRY_MINUTES = 10;
export const TAP_TEST_CARDS = [
  // Tried 2026-12-29 with the shared test key in AED: this Mastercard was CAPTURED after 3-D Secure.
  // Tap's Visa 4508 7500 1574 1019 (01/39) was declined twice with code 515, so it is not listed.
  { brand: "Mastercard", number: "5123 4500 0000 0008", expiry: "01/39", cvv: "100", note: "approved (3-D Secure test step): use this one" },
  { brand: "Visa", number: "4012 0000 3333 0026", expiry: "05/22", cvv: "100", note: "declined" },
] as const;

const TAP_BASE = "https://api.tap.company/v2";
type TapBody = TapCharge & { errors?: { description?: string }[] };

/**
 * One call to Tap. Every way it can fail becomes a plain message (unreachable, timed out, an answer
 * that is not data, a refusal); fetch is passed in so the failures can be tested.
 */
export async function tapCall(key: string, path: string, init: RequestInit, fetchImpl: typeof fetch): Promise<TapBody> {
  let r: Response;
  try {
    r = await fetchImpl(TAP_BASE + path, { ...init, headers: { Authorization: "Bearer " + key, "Content-Type": "application/json", Accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(15_000) });
  } catch (e) {
    throw new Error(`Tap's test service could not be reached (${(e as Error).name === "TimeoutError" ? "timed out" : "network error"}). Try again in a moment.`);
  }
  const text = await r.text();
  let j: unknown;
  try { j = JSON.parse(text); } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
    throw new Error(`Tap's test service answered HTTP ${r.status} without data. Try again in a moment.`);
  }
  const body = j as TapBody;
  if (!r.ok) throw new Error(`Tap refused the request (HTTP ${r.status}${body.errors?.[0]?.description ? `: ${body.errors[0].description}` : ""}).`);
  return body;
}

/** Only Tap test keys are accepted; a live key is refused outright. */
export function tapKeyProblem(key: string | undefined): string | null {
  if (!key) return "not set";
  if (key.startsWith("sk_live_")) return "a live Tap key is refused: this site takes Tap test payments only";
  if (!/^sk_test_[A-Za-z0-9]{10,}$/.test(key)) return "not a Tap test secret key";
  return null;
}

/** Fils → Tap's amount (major units, 2 decimals for AED). */
export const filsToTap = (fils: number) => Math.round(fils) / 100;
export const tapToFils = (amount: unknown) => (typeof amount === "number" && Number.isFinite(amount) ? Math.round(amount * 100) : NaN);

/**
 * Tap's response code in plain words. Labels follow Tap's charge response code table; Tap gives no
 * further detail for them (515 is only "Declined, Tap": a decline by Tap itself, not by the bank).
 */
const TAP_REASONS: Record<string, string> = {
  "301": "left on the payment page", "302": "cancelled on the payment page", "304": "the payment page expired",
  "401": "the payment failed", "501": "declined", "502": "the security code (CVV) was wrong", "503": "3-D Secure was not passed",
  "504": "the card is not set up for 3-D Secure", "505": "insufficient funds", "506": "this kind of payment is not supported",
  "507": "declined by the card's bank", "508": "the card's bank did not answer", "509": "declined by the card's bank", "510": "the card's bank asked for a referral",
  "511": "the card's bank had an error", "512": "the card was not authenticated", "513": "the acquiring bank had an error", "514": "declined by the card's bank risk check",
  "515": "declined by Tap itself, not by the card's bank", "516": "authentication failed", "701": "the payment was restricted", "801": "timed out", "901": "unknown result",
};
export function tapReason(code: unknown): string | undefined {
  const c = typeof code === "string" ? code : typeof code === "number" ? String(code) : "";
  if (!c || c === "000" || c === "100") return undefined;
  return TAP_REASONS[c] ? `${TAP_REASONS[c]} (Tap code ${c})` : `Tap code ${c}`;
}

/** Tap's charge status in the provider words the payment model already understands. */
export function tapState(status: unknown): string {
  switch (String(status ?? "").toUpperCase()) {
    case "INITIATED": case "IN PROGRESS": return "STARTED";
    case "CAPTURED": return "CAPTURED";
    case "DECLINED": case "FAILED": case "RESTRICTED": return "FAILED";
    case "CANCELLED": case "ABANDONED": case "VOID": return "REVERSED";
    case "TIMEDOUT": return "EXPIRED";
    default: return "UNKNOWN";
  }
}

export type TapCharge = {
  id?: unknown; status?: unknown; live_mode?: unknown; amount?: unknown; currency?: unknown;
  reference?: { order?: unknown; transaction?: unknown; gateway?: unknown; payment?: unknown };
  transaction?: { url?: unknown; created?: unknown };
  response?: { code?: unknown; message?: unknown };
};

/**
 * A Tap charge as a ProviderOrder. A live-mode charge gets another outlet name, so the payment's
 * one verification rule sends it to review; the order reference we sent travels as merchantOrder.
 */
export function tapOrder(c: TapCharge): ProviderOrder {
  return {
    outlet: c.live_mode === false ? TAP_OUTLET : "tap-live-or-unknown",
    reference: typeof c.id === "string" ? c.id : "",
    action: "PURCHASE",
    amountFils: tapToFils(c.amount),
    currency: typeof c.currency === "string" ? c.currency : "",
    state: tapState(c.status),
    refundedFils: 0,
    merchantOrder: typeof c.reference?.order === "string" ? c.reference.order : "",
    ...(tapReason(c.response?.code) ? { reason: tapReason(c.response?.code) } : {}),
  };
}

/** The string Tap signs for a charge webhook, field by field as documented. */
export function tapHashInput(c: TapCharge): string {
  const amount = typeof c.amount === "number" ? c.amount.toFixed(2) : String(c.amount ?? "");
  const s = (v: unknown) => (v === undefined || v === null ? "" : String(v));
  return `x_id${s(c.id)}x_amount${amount}x_currency${s(c.currency)}x_gateway_reference${s(c.reference?.gateway)}x_payment_reference${s(c.reference?.payment)}x_status${s(c.status)}x_created${s(c.transaction?.created)}`;
}
export function tapHashOk(c: TapCharge, header: string | null, key: string): boolean {
  if (!header) return false;
  const want = createHmac("sha256", key).update(tapHashInput(c)).digest("hex");
  const a = Buffer.from(want), b = Buffer.from(header.trim().toLowerCase());
  return a.length === b.length && timingSafeEqual(a, b);
}
