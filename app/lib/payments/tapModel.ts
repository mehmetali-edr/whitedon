// Tap Payments (test mode only): the pure parts, unit-tested. Server code is in ./tap.ts.
//
// Docs (developers.tap.company, read 2026-12-29): POST /v2/charges with amount in major units,
// GET /v2/charges/{id}; statuses INITIATED, CAPTURED, DECLINED, CANCELLED, ABANDONED, FAILED,
// RESTRICTED, VOID, TIMEDOUT, UNKNOWN; webhook header "hashstring" = hex HMAC-SHA256 with the secret
// key over x_id…x_amount…x_currency…x_gateway_reference…x_payment_reference…x_status…x_created.
import { createHmac, timingSafeEqual } from "node:crypto";
import type { ProviderOrder } from "./model";

export const TAP_OUTLET = "tap-test";
export const TAP_TEST_CARDS = [
  { brand: "Visa", number: "4508 7500 1574 1019", expiry: "01/39", cvv: "100", note: "approved (3-D Secure test step)" },
  { brand: "Mastercard", number: "5123 4500 0000 0008", expiry: "01/39", cvv: "100", note: "approved (3-D Secure test step)" },
  { brand: "Visa", number: "4012 0000 3333 0026", expiry: "05/22", cvv: "100", note: "declined" },
] as const;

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
