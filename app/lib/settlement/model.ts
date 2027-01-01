// R03 settlement simulation: the pure rules. No I/O here; unit-tested.
//
// A guest pays in dirhams (card or Aani, test). In "AED only" mode (the default) nothing on Solana
// changes. In "Settlement simulation" mode, once the payment is verified with the provider, a separate
// test key labelled "WhiteDon settlement partner (simulation)" runs the real donate instruction once,
// with test tokens, into the campaign's vault on a TEST program. It rehearses what a licensed partner
// would do (take dirhams, convert, fund the vault). No real money is converted.

export type Mode = "aed_only" | "settlement_sim";
export const PARTNER_LABEL = "WhiteDon settlement partner (test)";

// ---------------------------------------------------------------- A1: where the simulation may run
export const GENESIS = {
  devnet: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG",
  mainnet: "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d",
  testnet: "4uhcVJyU9pJkvQyS88uRDiswHXSCkY3zQawwpjk2NsNY",
} as const;

export type SimEnv = {
  /** GUEST_SETTLEMENT_SIM */
  flag?: string;
  /** GUEST_SETTLEMENT_LIVE: the second, explicit switch that lets it run on the live program (devnet only) */
  liveFlag?: string;
  /** the program this deployment talks to, and the live one */
  program: string;
  liveProgram: string;
  /** the cluster's genesis hash, read from the RPC; null when it could not be read */
  genesis: string | null;
  /** the RPC address, to recognise a local validator */
  rpc: string;
  /** the payment provider is in test mode (simulated, Tap sk_test_, N-Genius sandbox) */
  providerTest: boolean;
  /** the partner key is configured */
  partnerKey: boolean;
};

const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?\/?$/;

/** The cluster by genesis hash: devnet, or localnet (a local RPC that is neither mainnet nor testnet). */
export function clusterOf(genesis: string | null, rpc: string): "devnet" | "localnet" | "mainnet" | "testnet" | "unknown" {
  if (!genesis) return "unknown";
  if (genesis === GENESIS.devnet) return "devnet";
  if (genesis === GENESIS.mainnet) return "mainnet";
  if (genesis === GENESIS.testnet) return "testnet";
  return LOCAL.test(rpc) ? "localnet" : "unknown";
}

/** Why the settlement simulation cannot run here, or null when every condition holds. */
export function simProblem(e: SimEnv): string | null {
  if (e.flag !== "on") return "Sending to the vault is off here.";
  // the live program needs a second explicit switch; every other check below still applies (mainnet stays impossible)
  if (e.program === e.liveProgram && e.liveFlag !== "on") return "Sending to the vault is not switched on for the live program.";
  const c = clusterOf(e.genesis, e.rpc);
  if (c !== "devnet" && c !== "localnet") return c === "unknown" ? "The cluster could not be confirmed as devnet or a local validator." : `The cluster is ${c}: this runs only on Solana devnet or a local validator.`;
  if (!e.providerTest) return "The payment provider is not in test mode.";
  if (!e.partnerKey) return "The settlement partner's test key is not set here.";
  return null;
}

// ---------------------------------------------------------------- A3: the synthetic quote
/** AED per USD, fixed peg (Central Bank of the UAE), in basis points of a dirham: 3.6725 */
export const PEG_BP = 36725;
export const TOKEN_DECIMALS = 6;
export const QUOTE_VERSION = 1;
export const SIM_QUOTE_SECS = 30 * 60;

export type SynthQuote = {
  source: "synthetic, test";
  version: number;
  /** AED per one token dollar, as text and in basis points */
  rate: "3.6725";
  rateBp: number;
  at: number;
  expiresAt: number;
  rounding: "down to the whole token unit";
  /** what the person pays, whole fils */
  grossFils: number;
  /** the provider's cost in this example, whole fils, and who bears it */
  providerCostFils: number;
  conversionCostFils: number;
  costBorneBy: "the sample charity (example)";
  /** what goes to the campaign vault: whole token units (10^-6 of a test dollar) for the full amount */
  units: string;
};

/** fils → token units at the peg, rounded down to the whole unit. BigInt: no float drift. */
export const unitsOfFils = (fils: number) => (BigInt(fils) * BigInt(10 ** TOKEN_DECIMALS) * BigInt(10_000)) / (BigInt(100) * BigInt(PEG_BP));

export function synthQuote(grossFils: number, providerCostFils: number, now: number): SynthQuote {
  if (!Number.isSafeInteger(grossFils) || grossFils <= 0) throw new Error("The amount must be whole fils.");
  if (!Number.isSafeInteger(providerCostFils) || providerCostFils < 0) throw new Error("The cost must be whole fils.");
  // the zakat the person chose is never reduced: the vault gets the full converted amount, and the
  // example cost is shown apart, borne by the sample charity
  return { source: "synthetic, test", version: QUOTE_VERSION, rate: "3.6725", rateBp: PEG_BP, at: now, expiresAt: now + SIM_QUOTE_SECS, rounding: "down to the whole token unit", grossFils, providerCostFils, conversionCostFils: 0, costBorneBy: "the sample charity (example)", units: unitsOfFils(grossFils).toString() };
}

/** Why this quote cannot be used now, or null. An expired or missing quote stops the step. */
export function quoteProblem(q: SynthQuote | undefined | null, grossFils: number, now: number): string | null {
  if (!q) return "There is no conversion quote for this payment. Confirm a new one.";
  if (q.source !== "synthetic, test" || q.version !== QUOTE_VERSION) return "This quote is of an older kind. Confirm a new one.";
  if (q.grossFils !== grossFils || q.units !== unitsOfFils(grossFils).toString()) return "The quote does not match the payment. Confirm a new one.";
  if (now >= q.expiresAt) return "The conversion quote has expired. Confirm a new one.";
  return null;
}

// ---------------------------------------------------------------- A2: intents and attempts
export type Intent = {
  id: string;
  institution: string;
  campaign: number;
  /** the program and cluster it was confirmed for */
  environment: { program: string; cluster: string };
  fund: "zakat" | "sadaqah";
  amountFils: number;
  currency: "AED";
  quoteId: string;
  quoteVersion: number;
  mode: Mode;
  /** payment attempts, oldest first (payment record ids) */
  attempts: string[];
  /** the attempt that funds it (the first that succeeded); later successes are possible duplicates */
  paidBy?: string;
  duplicates?: string[];
  ownerHash?: string;
  createdAt: number;
};

export type AttemptState = "pending" | "succeeded" | "failed" | "cancelled" | "refunded_partial" | "refunded" | "chargeback" | "unknown" | "needs_review";
/**
 * Whether a second charge may start, given the last attempt as the provider shows it NOW (checked
 * first). Only a failed or cancelled attempt frees a retry; an open or unclear one never does.
 */
export function retryProblem(last: AttemptState | null): string | null {
  if (last === null) return null;
  if (last === "failed" || last === "cancelled") return null;
  if (last === "pending" || last === "unknown") return "The last attempt is still open or unclear at the provider. Wait for its answer before paying again.";
  if (last === "needs_review") return "The last attempt is under review. It cannot be paid again from here.";
  return "This donation is already paid.";
}

/** A success of an attempt: the first funds the intent; a later one is kept and marked a possible duplicate. */
export function markPaid(i: Intent, attempt: string): { intent: Intent; duplicate: boolean } {
  if (!i.attempts.includes(attempt)) throw new Error("Not an attempt of this donation.");
  if (!i.paidBy || i.paidBy === attempt) return { intent: { ...i, paidBy: attempt }, duplicate: false };
  const d = new Set(i.duplicates ?? []);
  d.add(attempt);
  return { intent: { ...i, duplicates: [...d] }, duplicate: true };
}

// ---------------------------------------------------------------- A5: the settlement record
export type SettleState = "planned" | "signed" | "submitted" | "confirmed" | "verified" | "needs_review";
export type TxAttempt = { sig: string; blockhash: string; lastValid: number; bytes: string; at: number; outcome?: "landed" | "failed" | "expired" };
export type BankEvent = { kind: "refunded_partial" | "refunded" | "chargeback"; fils: number; at: number };
export type Settlement = {
  /** the unique key: the donation intent, or the payment for records made before intents */
  key: string;
  /** the one payment that funds it */
  payment: string;
  /** random; only its hash goes on chain (memo), so the gift can be found with no private data */
  id: string;
  state: SettleState;
  kind: 0 | 1;
  campaign: number;
  program: string;
  cluster: string;
  mint: string;
  partner: string;
  quote: SynthQuote;
  attempts: TxAttempt[];
  /** the worker that holds it; no key lock is held during network calls */
  lease?: { holder: string; until: number };
  blocked?: string;
  review?: string;
  verified?: { at: number; donation: string; sig: string };
  bank?: BankEvent[];
  events: { at: number; note: string }[];
  createdAt: number;
  updatedAt: number;
};

export const LEASE_SECS = 90;
export const MAX_TX_ATTEMPTS = 4;
export const memoOf = (hashHex: string) => "whitedon:settle:" + hashHex;

/** kind zakat (1) for a zakat intent, gift (0) for sadaqah; fixed once, never relabelled */
export const kindOf = (fund: "zakat" | "sadaqah"): 0 | 1 => (fund === "zakat" ? 1 : 0);

/** Takes the lease when nobody holds a live one. Returns the new record, or null when it is held. */
export function takeLease(s: Settlement, holder: string, now: number): Settlement | null {
  if (s.state === "verified" || s.state === "needs_review") return null;
  if (s.lease && s.lease.until > now && s.lease.holder !== holder) return null;
  return { ...s, lease: { holder, until: now + LEASE_SECS } };
}
export const holds = (s: Settlement | null, holder: string, now: number) => !!s?.lease && s.lease.holder === holder && s.lease.until > now;

/** confirmation: the commitment the RPC reports for the signature (processed, confirmed, finalized) */
export type ChainSeen = { status: { err: unknown; confirmation?: string | null } | null; finalizedHeight: number | null; inHistory: boolean };
/**
 * What to do with the last transaction, from what the chain shows:
 * - landed (no error) → confirmed
 * - failed on chain → a new transaction (proven failed)
 * - not found, finalized height past its limit and not in the signature history → a new one (expired)
 * - otherwise resend the same bytes while the blockhash is valid, and look again
 */
export function nextForTx(a: TxAttempt, seen: ChainSeen): "confirmed" | "rebuild-failed" | "rebuild-expired" | "resend" | "wait" {
  if (seen.status) {
    const c = seen.status.confirmation ?? null;
    // an error is proof only once finalized: one seen on a fork that is later dropped is not
    if (seen.status.err) return c === "finalized" ? "rebuild-failed" : "wait";
    return c === "confirmed" || c === "finalized" ? "confirmed" : "wait";
  }
  if (seen.inHistory) return "resend";
  if (seen.finalizedHeight !== null && seen.finalizedHeight > a.lastValid) return "rebuild-expired";
  return "resend";
}

/** fix 3: a new attempt joins the intent only if the last attempt is still the one that was checked. */
export function appendAttempt(i: Intent, checkedLast: string, next: string): Intent {
  if (i.paidBy) throw new Error("This donation is already paid.");
  if (i.attempts[i.attempts.length - 1] !== checkedLast) throw new Error("This donation is already being tried again. Open the newest attempt.");
  return { ...i, attempts: [...i.attempts, next] };
}

/** How long an attempt whose order call never answered stays unclear when no payment page reached the person. */
export const OPENING_WINDOW_SECS = 3600;
/**
 * An attempt is recorded BEFORE the provider is called. If the call never answered, the provider may
 * still have opened an order. Without its payment page (which only that answer carries) nobody can pay
 * it, so after the window it is treated as cancelled; once a page was shown, it stays unclear until the
 * provider answers. null: the order is known and is asked of the provider as usual.
 */
export function openingState(a: { openedAt: number; payUrlGiven: boolean; providerOrder?: string }, now: number): "unknown" | "cancelled" | null {
  if (a.providerOrder) return null;
  if (!a.payUrlGiven && now - a.openedAt > OPENING_WINDOW_SECS) return "cancelled";
  return "unknown";
}

// ---------------------------------------------------------------- A6: checking the gift before "done"
export type GiftExpect = { program: string; cluster: string; mint: string; campaignPda: string; kind: 0 | 1; units: string; signer: string; memo: string };
export type GiftSeen = { ok: boolean; cluster: string; programs: string[]; signers: string[]; memos: string[]; donation: { pda: string; campaign: string; donor: string; amount: string; kind: number } | null; vaultMint: string | null };

/** Every difference between what was planned and what the chain holds. Empty = verified. */
export function giftProblems(x: GiftExpect, s: GiftSeen): string[] {
  const p: string[] = [];
  if (!s.ok) p.push("the transaction failed on chain");
  if (s.cluster !== x.cluster) p.push(`the cluster is ${s.cluster}, not ${x.cluster}`);
  if (!s.programs.includes(x.program)) p.push("the WhiteDon program was not called");
  if (!s.signers.includes(x.signer)) p.push("the settlement partner did not sign it");
  if (!s.memos.includes(x.memo)) p.push("the settlement memo is missing");
  if (!s.donation) p.push("no donation record was created");
  else {
    if (s.donation.campaign !== x.campaignPda) p.push("the donation is for another campaign");
    if (s.donation.donor !== x.signer) p.push("the donation's donor is not the settlement partner");
    if (s.donation.amount !== x.units) p.push(`the amount is ${s.donation.amount} units, not ${x.units}`);
    if (s.donation.kind !== x.kind) p.push(`the kind is ${s.donation.kind === 1 ? "zakat" : "gift"}, not ${x.kind === 1 ? "zakat" : "gift"}`);
  }
  if (s.vaultMint !== x.mint) p.push("the vault holds another token");
  return p;
}

// ---------------------------------------------------------------- A9: the bank side after settlement
/** A refund or chargeback after the vault was funded: recorded once per event, for review; the chain is never reversed. */
export function withBankEvent(s: Settlement, e: BankEvent): Settlement {
  if ((s.bank ?? []).some((b) => b.kind === e.kind && b.fils === e.fils)) return s;
  const funded = s.state === "verified" || s.state === "confirmed" || s.state === "submitted" || s.state === "signed";
  const note = `${e.kind === "chargeback" ? "chargeback" : e.kind === "refunded" ? "full refund" : "partial refund"} of AED ${(e.fils / 100).toFixed(2)} at the bank${funded ? " after the vault was funded: the gift on Solana stays; a person reviews it (no automatic reversal)" : ""}`;
  return { ...s, bank: [...(s.bank ?? []), e], review: funded ? note : s.review, events: [...s.events, { at: e.at, note }], updatedAt: e.at };
}

// ---------------------------------------------------------------- A8: the events, each with its own source
export type EvState = "done" | "pending" | "unknown" | "failed" | "expired" | "refunded" | "disputed";
export type TimelineEvent = { key: string; title: string; state: EvState; at?: number; source: string; responsible: string; evidence?: string; level?: "this payment" | "campaign-level evidence"; simulation?: true };

type PayLike = { state: string; paidAt?: number; provider: string; terms: { recipient: string; title: string; mode?: Mode }; settled?: { at: number; evidence: string }; allocated?: { at: number; evidence: string } };
type CampaignEvidence = { invoiceApproved?: { at: number; ref: string } | null; supplierPaid?: { at: number; ref: string } | null; delivered?: { at: number; ref: string } | null };

export function timeline(p: PayLike, s: Settlement | null, c: CampaignEvidence): TimelineEvent[] {
  const bankState: EvState | null = p.state === "chargeback" ? "disputed" : p.state === "refunded" || p.state === "refunded_partial" ? "refunded" : null;
  const collected: EvState = p.paidAt ? bankState ?? "done" : p.state === "failed" ? "failed" : p.state === "cancelled" ? "expired" : p.state === "unknown" ? "unknown" : "pending";
  const sim = p.terms.mode === "settlement_sim";
  const vault: EvState = !sim ? "pending" : !s ? (p.paidAt ? "pending" : "pending") : s.state === "verified" ? "done" : s.state === "needs_review" ? "unknown" : s.blocked ? "expired" : "pending";
  const campaign = (key: string, title: string, e: { at: number; ref: string } | null | undefined): TimelineEvent => ({ key, title, state: e ? "done" : "pending", ...(e ? { at: e.at, evidence: e.ref } : {}), source: "the campaign's own records on Solana", responsible: p.terms.recipient, level: "campaign-level evidence" });
  return [
    { key: "collected", title: "Collected", state: collected, ...(p.paidAt ? { at: p.paidAt } : {}), source: p.provider === "simulated" ? "built-in test payment page" : p.provider === "tap" ? "Tap (test mode)" : "N-Genius (sandbox)", responsible: "the payment provider", level: "this payment" },
    { key: "settled", title: "Settled to the charity account", state: p.settled ? "done" : sim && s?.state === "verified" ? "done" : "pending", ...(p.settled ? { at: p.settled.at, evidence: p.settled.evidence } : sim && s?.verified ? { at: s.verified.at, evidence: "test settlement by the partner" } : {}), source: sim ? PARTNER_LABEL : "the provider's settlement report", responsible: sim ? "the WhiteDon settlement partner (test)" : "the payment provider", level: "this payment", ...(sim ? { simulation: true as const } : {}) },
    { key: "allocated", title: "Allocated to the campaign", state: p.allocated || (sim && s?.state === "verified") ? "done" : "pending", ...(p.allocated ? { at: p.allocated.at, evidence: p.allocated.evidence } : sim && s?.verified ? { at: s.verified.at, evidence: `campaign ${s.campaign}` } : {}), source: sim ? PARTNER_LABEL : p.terms.recipient, responsible: p.terms.recipient, level: "this payment", ...(sim ? { simulation: true as const } : {}) },
    { key: "vault", title: "Moved to the campaign vault on Solana", state: vault, ...(s?.verified ? { at: s.verified.at, evidence: s.verified.sig } : {}), source: sim ? "Solana devnet (test program), checked by WhiteDon" : "not in this mode: AED only", responsible: sim ? "the WhiteDon settlement partner (test)" : "nobody: this payment stays in dirhams", level: "this payment", ...(sim ? { simulation: true as const } : {}) },
    campaign("invoice", "Invoice approved", c.invoiceApproved),
    campaign("supplier", "Supplier paid", c.supplierPaid),
    campaign("delivered", "Delivered", c.delivered),
  ];
}

/** The public side of a settlement: no identity, contact, wealth, payment id or private receipt key. */
export const publicGift = (s: Settlement) => (s.verified ? { campaign: s.campaign, kind: s.kind === 1 ? "zakat" : "gift", units: s.quote.units, sig: s.verified.sig, partner: PARTNER_LABEL, simulation: true as const } : null);
