// Guest card payments (test): the record, its states and the one verification rule. Pure, unit-tested.
//
// A card payment is NOT a Solana donation: it never shows as a gift, a vault balance or a signature,
// is not counted in on-chain totals and is not linked to anyone's zakat period. Its record is a
// "test payment record", not the charity's official receipt.
//
// Money is in fils (1 AED = 100 fils), whole numbers only.

export type Purpose = "zakat" | "sadaqah";
export type ProviderName = "ngenius" | "simulated" | "tap";
/** How the person pays: a card on the provider page, or Aani (UAE instant bank payment, approved in their own bank app). */
export type Method = "card" | "aani";
export type PayState = "pending" | "succeeded" | "failed" | "cancelled" | "refunded_partial" | "refunded" | "chargeback" | "unknown" | "needs_review";

/** What the server fixed when the person confirmed. The client never sends these again. */
export type Terms = {
  campaign: number;
  slug: string;
  title: string;
  recipient: string;
  purpose: Purpose;
  /** Missing on records made before Aani was added: those are card payments. */
  method?: Method;
  amountFils: number;
  currency: "AED";
  /** Example fee until the provider quotes one (labelled as an example everywhere). */
  feeFils: number;
  feeNote: string;
  /** R03: fixed when the person confirms. Missing = "aed_only" (records made before the modes). */
  mode?: import("../settlement/model").Mode;
};

/** The provider's order, read from the provider itself and normalised. Never taken from a request body. */
export type ProviderOrder = {
  outlet: string;
  reference: string;
  action: string;
  amountFils: number;
  currency: string;
  /** The provider's own state word, e.g. STARTED, AUTHORISED, CAPTURED, PURCHASED, FAILED, REVERSED. */
  state: string;
  refundedFils: number;
  chargeback?: boolean;
  /** Our own order reference as the provider echoes it back (Tap), when the provider keeps one. */
  merchantOrder?: string;
  /** The provider's own reason for a failure, in plain words, when it gives one. */
  reason?: string;
};

export type PayEvent = { at: number; source: "create" | "return" | "webhook" | "poll" | "demo"; state: PayState; note: string };
export type Step = { at: number; source: string; evidence: string };

export type PaymentRecord = {
  id: string;
  provider: ProviderName;
  /** Our opaque order reference sent to the provider, checked against what it echoes back. */
  merchantOrder?: string;
  providerOrder?: string;
  outlet?: string;
  terms: Terms;
  state: PayState;
  refundedFils: number;
  review?: string;
  /** The provider's reason for the last failure or cancellation, in plain words. */
  reason?: string;
  /** Set once, the first time the provider shows the money taken. */
  receiptNo?: string;
  /** Hash of the creating browser's owner token (lib/payments/owner.ts). */
  ownerHash?: string;
  paidAt?: number;
  settled?: Step;
  allocated?: Step;
  delivered?: Step;
  /** R03: the donation intent this attempt belongs to (missing on older records) */
  intent?: string;
  /** R03: the synthetic conversion quote the person confirmed (settlement simulation only) */
  settleQuote?: import("../settlement/model").SynthQuote;
  /** R03: a second real charge of the same intent: kept, never funded, in the review queue */
  duplicateOf?: string;
  /** fix 3: recorded before the provider is called; cleared once its order is known */
  opening?: { at: number; payUrlGiven: boolean };
  events: PayEvent[];
  createdAt: number;
  updatedAt: number;
};

export const MIN_FILS = 1_000; // AED 10
export const MAX_FILS = 1_000_000; // AED 10,000

/** "1000", "1,000.50" → fils; null for anything not a positive amount with at most two decimals. */
export function aedToFils(v: unknown): number | null {
  const s = String(v ?? "").replace(/,/g, "").trim();
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(s)) return null;
  const [w, f = ""] = s.split(".");
  const fils = Number(w) * 100 + Number((f + "00").slice(0, 2));
  return fils > 0 ? fils : null;
}
/** "AED 1,000.00" with a no-break space, so the currency never ends a line apart from its number. */
export const filsText = (f: number) => "AED\u00a0" + (f / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Example only (no provider quote yet): 2.75% + AED 1.00, rounded to the fils. */
export const EXAMPLE_FEE_NOTE = "example fee (2.75% + AED\u00a01.00), not a provider quote";
/** Records saved before amounts used a no-break space still read "AED 1,000.00": join them for display. */
export const joinAmounts = (s: string) => s.replace(/AED (?=\d)/g, "AED\u00a0");
export const exampleFee = (amountFils: number) => Math.round((amountFils * 275) / 10_000) + 100;

const RANK: Record<PayState, number> = { unknown: 0, pending: 1, failed: 2, cancelled: 2, succeeded: 3, refunded_partial: 4, refunded: 5, chargeback: 6, needs_review: 7 };

/** The provider's state in our words. AUTHORISED is a hold on the card, not a completed charge. */
export function mapState(o: ProviderOrder): PayState {
  const s = o.state.toUpperCase();
  if (o.chargeback || s === "CHARGEBACK" || s === "DISPUTED") return "chargeback";
  if (s === "CAPTURED" || s === "PURCHASED" || s === "PARTIALLY_REFUNDED" || s === "REFUNDED" || s === "PARTIALLY_CAPTURED") {
    if (o.refundedFils >= o.amountFils && o.amountFils > 0) return "refunded";
    if (o.refundedFils > 0) return "refunded_partial";
    return s === "PARTIALLY_CAPTURED" ? "needs_review" : "succeeded";
  }
  if (s === "STARTED" || s === "AWAIT_3DS" || s === "AUTHORISED" || s === "PENDING" || s === "AWAITING_PAYMENT") return "pending";
  if (s === "FAILED" || s === "DECLINED") return "failed";
  if (s === "REVERSED" || s === "CANCELLED" || s === "CANCELED" || s === "VOIDED" || s === "EXPIRED") return "cancelled";
  return "unknown";
}

/** Why the provider's order does not belong to this payment, or null when every term matches. */
export function mismatch(r: PaymentRecord, o: ProviderOrder): string | null {
  if (!r.providerOrder || o.reference !== r.providerOrder) return "the order reference does not match";
  if (r.merchantOrder !== undefined && o.merchantOrder !== r.merchantOrder) return "our order reference does not match";
  if (o.outlet === "tap-live-or-unknown") return "the charge is not a Tap test-mode charge";
  if (r.outlet && o.outlet !== r.outlet) return "the outlet does not match";
  if (o.action.toUpperCase() !== "PURCHASE") return `the order type is ${o.action}, not PURCHASE`;
  if (o.currency !== r.terms.currency) return `the currency is ${o.currency}, not ${r.terms.currency}`;
  if (o.amountFils !== r.terms.amountFils) return `the amount is ${filsText(o.amountFils)}, not ${filsText(r.terms.amountFils)}`;
  if (o.refundedFils < 0 || o.refundedFils > o.amountFils) return "the refunded amount is out of range";
  return null;
}

/**
 * The one verification step. Return pages, webhooks and polls all call it with an order read from the
 * provider. Idempotent: the same order applied twice changes nothing. Out of order: a state never moves
 * back (a late "pending" after "succeeded" is ignored). A mismatch puts the payment on review and
 * never issues a receipt.
 */
export function applyOrder(r: PaymentRecord, o: ProviderOrder, source: PayEvent["source"], now: number, receiptNo: () => string): PaymentRecord {
  if (r.state === "needs_review") return r;
  const bad = mismatch(r, o);
  if (bad) return { ...r, state: "needs_review", review: bad, updatedAt: now, events: [...r.events, { at: now, source, state: "needs_review", note: bad }] };
  const next = mapState(o);
  const sameRefund = o.refundedFils === r.refundedFils;
  if (next === r.state && sameRefund) return r; // a duplicate event
  if (RANK[next] < RANK[r.state] || (next === "unknown" && r.state !== "unknown")) {
    return { ...r, updatedAt: now, events: [...r.events, { at: now, source, state: r.state, note: `ignored an older provider state (${o.state})` }] };
  }
  const taken = next === "succeeded" || next === "refunded_partial" || next === "refunded" || next === "chargeback";
  return {
    ...r,
    state: next,
    refundedFils: Math.max(r.refundedFils, o.refundedFils),
    receiptNo: r.receiptNo ?? (taken ? receiptNo() : undefined),
    paidAt: r.paidAt ?? (taken ? now : undefined),
    ...(o.reason && !taken ? { reason: o.reason } : {}),
    updatedAt: now,
    events: [...r.events, { at: now, source, state: next, note: `provider state ${o.state}${o.reason ? ` (${o.reason})` : ""}${o.refundedFils ? `, ${filsText(o.refundedFils)} refunded` : ""}` }],
  };
}

/** Money as it stands: gross, fee, refunds and what reaches the charity (all fils). */
export function amounts(r: PaymentRecord) {
  const gross = r.terms.amountFils;
  const refunded = r.refundedFils;
  const kept = Math.max(0, gross - refunded);
  const fee = kept > 0 ? r.terms.feeFils : 0;
  return { gross, refunded, kept, fee, net: Math.max(0, kept - fee) };
}

/** How a payment's provider is named on the page and the record. */
export function providerLabel(p: ProviderName): string {
  return p === "tap" ? "Tap test payment" : p === "ngenius" ? "N-Genius order" : "built-in test payment page";
}

/** The four steps, each with its own evidence; a missing one says what it waits for and who gives it. */
export function steps(r: PaymentRecord) {
  const paid = r.paidAt ? { at: r.paidAt, source: providerLabel(r.provider), evidence: "state read from the provider", ref: r.providerOrder } : null;
  return [
    { key: "paid", title: "Paid", done: paid, waiting: methodOf(r.terms) === "aani" ? "Waiting: the approval in the giver's bank app (the bank confirms it through the provider)" : "Waiting: the card payment (the payment provider confirms it)" },
    { key: "settled", title: "Settled to the charity", done: paid ? r.settled ?? null : null, waiting: `Waiting: the provider's settlement to ${r.terms.recipient} (the provider's settlement report)` },
    { key: "allocated", title: "Allocated to the campaign", done: paid && r.settled ? r.allocated ?? null : null, waiting: `Waiting: ${r.terms.recipient} records the campaign allocation` },
    { key: "delivered", title: "Delivered", done: paid && r.settled && r.allocated ? r.delivered ?? null : null, waiting: `Waiting: a delivery record (the aid provided, confirmed by ${r.terms.recipient})` },
  ];
}

// ---------------------------------------------------------------- Aani (simulated in this test)
/** The published general Aani limit per payment. Above it Aani is not offered. */
export const AANI_MAX_FILS = 5_000_000; // AED 50,000
/** How long the waiting screen counts down before it says "no answer yet". */
export const AANI_WAIT_SECS = 120;
/** When the request itself expires: after this the bank can no longer approve it. */
export const AANI_EXPIRY_SECS = 300;
export const AANI_FEE_NOTE = "Aani fee not known yet, so none is counted in this test";
export const methodOf = (t: Terms): Method => t.method ?? "card";
export const methodName = (m: Method) => (m === "aani" ? "Aani (instant bank payment)" : "card");

/** Why a method cannot take this amount, or null. */
export function methodProblem(m: Method, fils: number): string | null {
  if (m === "aani" && fils > AANI_MAX_FILS) return `Aani takes at most ${filsText(AANI_MAX_FILS)} per payment, so it is not offered for this amount.`;
  return null;
}

export type SimOutcome = "pay" | "decline" | "cancel" | "approve" | "expire";
/**
 * What a simulated order becomes. Only an order still waiting (STARTED) moves; anything after that is
 * left as it is, so a second click or a repeated event changes nothing. An expired Aani request can
 * no longer be approved.
 */
export function simNext(o: { state: string; method?: Method; expiresAt?: number }, outcome: SimOutcome, now: number): string {
  const state = simState(o, now);
  if (state !== "STARTED") {
    if (outcome === "approve" && state === "EXPIRED") throw new Error("This request has expired: the bank can no longer approve it. Start a new payment.");
    return state;
  }
  if (o.method === "aani") {
    if (outcome === "approve") return "PURCHASED";
    if (outcome === "decline") return "FAILED";
    if (outcome === "expire" || outcome === "cancel") return "EXPIRED";
    throw new Error("Not an Aani outcome.");
  }
  if (outcome === "pay") return "CAPTURED";
  if (outcome === "decline") return "FAILED";
  if (outcome === "cancel") return "REVERSED";
  throw new Error("Not a card outcome.");
}
/** A waiting Aani request past its expiry reads as EXPIRED. */
export const simState = (o: { state: string; method?: Method; expiresAt?: number }, now: number) =>
  o.state === "STARTED" && o.method === "aani" && o.expiresAt !== undefined && now >= o.expiresAt ? "EXPIRED" : o.state;
