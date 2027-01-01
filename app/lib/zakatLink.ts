// R02: which person and which zakat period a payment on /zakat/pay belongs to, only as the giver says.
// Nothing here infers a period or a person from an amount, a date, a link or the payer.
// Pure (no storage, no window): the page, the server and the tests share these rules.
import { PEG_BP } from "./payments/prefill";
import type { PaymentRecord } from "./payments/model";
import type { Hawl, ZakatState } from "./hawl";
import type { DirectClass } from "./statement";

/** period: count it toward my current period · separate: a payment of its own · other: pay for someone else */
export type Choice = "period" | "separate" | "other";
export const CHOICES: Choice[] = ["period", "separate", "other"];
/** for someone else: their own period, or a separate payment made for them */
export type Target = "period" | "separate";

// ---------------------------------------------------------------- the draft (sessionStorage, never the URL)
export const LINK_DRAFT_VERSION = 2;
export const LINK_DRAFT_AGE = 30 * 60 * 1000;
export type LinkDraft = {
  v: typeof LINK_DRAFT_VERSION; slug: string; amount: string; at: number;
  choice?: Choice; person?: string; target?: Target; period?: string;
  /** the wallet and program the choice was made with: another one drops the choice */
  wallet?: string; program?: string;
};

const PERSON_ID = /^(me|[A-Za-z0-9_-]{1,40})$/;
const PERIOD_ID = /^[1-9A-HJ-NP-Za-km-z]{32,100}$|^p\d+$/;

/**
 * Reads a draft of this version or the older one ({slug, amount, at}). Broken, expired or future
 * drafts are null. A choice made with another wallet or program is dropped, and `notice` says so.
 */
export function readLinkDraft(raw: string | null, now: number, ctx: { wallet: string; program: string }): { draft: LinkDraft | null; notice: string } {
  if (!raw) return { draft: null, notice: "" };
  let d: Record<string, unknown>;
  try { d = JSON.parse(raw); } catch { return { draft: null, notice: "" }; }
  if (!d || typeof d !== "object" || Array.isArray(d)) return { draft: null, notice: "" };
  const at = d.at;
  if (typeof d.slug !== "string" || !/^[a-z0-9-]{0,120}$/.test(d.slug) || typeof d.amount !== "string" || !/^\d{0,12}(\.\d{0,2})?$/.test(d.amount) ||
    !Number.isSafeInteger(at) || (at as number) > now || now - (at as number) > LINK_DRAFT_AGE) return { draft: null, notice: "" };
  const out: LinkDraft = { v: LINK_DRAFT_VERSION, slug: d.slug, amount: d.amount, at: at as number };
  const choice = CHOICES.find((c) => c === d.choice);
  if (!choice) return { draft: out, notice: "" };
  const wallet = typeof d.wallet === "string" ? d.wallet : undefined;
  const program = typeof d.program === "string" ? d.program : undefined;
  if ((wallet && ctx.wallet && wallet !== ctx.wallet) || (program && program !== ctx.program)) {
    return { draft: out, notice: wallet && ctx.wallet && wallet !== ctx.wallet ? "Your earlier choice was made with another wallet, so it was cleared. Choose again." : "Your earlier choice was made on another test network, so it was cleared. Choose again." };
  }
  out.choice = choice;
  if (wallet) out.wallet = wallet;
  if (program) out.program = program;
  if (typeof d.person === "string" && PERSON_ID.test(d.person)) out.person = d.person;
  if (d.target === "period" || d.target === "separate") out.target = d.target;
  if (typeof d.period === "string" && PERIOD_ID.test(d.period)) out.period = d.period;
  return { draft: out, notice: "" };
}

/** What the giver confirmed. Any change of these makes the page ask again. */
export const confirmKey = (k: { wallet: string; choice?: string; person?: string; target?: string; period?: string; program: string; slug: string; cents: number }) =>
  JSON.stringify([k.wallet, k.choice ?? "", k.person ?? "", k.target ?? "", k.period ?? "", k.program, k.slug, k.cents]);

// ---------------------------------------------------------------- periods
type PeriodView = { hawl: Hawl | null; complete: boolean; period: { estimate: number; remaining: number } } | null;
const WALLET_LINK = "Open the zakat wallet to start or finish your period.";

/** Whether a payment may be counted toward this period now, and if not, exactly why. */
export function periodGate(v: PeriodView): { ok: true; reason?: undefined } | { ok: false; reason: string } {
  if (!v?.hawl) return { ok: false, reason: `There is no zakat period to count this toward. ${WALLET_LINK}` };
  if (!v.complete) return { ok: false, reason: "This period is not due yet: its lunar year (hawl) is still running. WhiteDon has no rule for paying early, so record it as a separate payment or pay when the year is complete." };
  if (!(v.period.estimate > 0)) return { ok: false, reason: `This period has no fixed estimate yet. In the zakat wallet, use “Fix this period's amount” (one signature, no payment), or make its first payment there.` };
  if (!(v.period.remaining > 0)) return { ok: false, reason: "Nothing is left to pay for this period. Record it as a separate payment instead." };
  return { ok: true };
}

/** The review: what is left now and what is expected after this payment (cents). */
export function reviewFor(remainingCents: number, cents: number) {
  const now = Math.max(0, Math.round(remainingCents));
  return { nowCents: now, afterCents: Math.max(0, now - cents), overCents: Math.max(0, cents - now) };
}
/** More than is left needs an explicit confirmation, as in the zakat wallet. */
export const overpayProblem = (remainingCents: number, cents: number, confirmed: boolean) =>
  cents > remainingCents && !confirmed ? "This is more than what is left for the period. Confirm that you want to pay more, or lower the amount." : null;

/** The campaign checks, made at the review and again just before the signature. */
export type CampaignFacts = { exists: boolean; closed: boolean; verified: boolean; zakatCategory: boolean; approved: boolean; remainingCents: number };
export function campaignProblem(c: CampaignFacts, cents: number): string | null {
  if (!c.exists) return "This campaign is unavailable. Choose another campaign.";
  if (c.closed) return "This campaign is closed now. Choose another campaign.";
  if (!c.verified) return "The organization of this campaign is not verified now.";
  if (!c.zakatCategory) return "This campaign does not take zakat.";
  if (!c.approved) return "This campaign has no eligibility review now.";
  if (cents > c.remainingCents) return "This amount is more than the campaign's remaining need now. Lower the amount or choose another campaign.";
  return null;
}

/**
 * When a signed payment is saved: a payment already on chain is never dropped. If its period changed
 * or is no longer open in the meantime, it is kept as "needs review" and counted nowhere.
 */
export function payOutcome(s: ZakatState, r: { period?: string }, complete: boolean): { review?: string } {
  if (!s.hawl) return { review: "The period is no longer open: this payment is kept for review and not counted." };
  if (s.hawl.startTx !== r.period) return { review: "The period changed before this payment was saved: it is kept for review and not counted." };
  if (!complete) return { review: "The period is not complete: this payment is kept for review and not counted." };
  return {};
}

// ---------------------------------------------------------------- guest AED test payments
/** AED fils to US cents at the fixed peg (3.6725), rounded to the cent. */
export const usdCentsOfFils = (fils: number) => Math.round((fils * 10000) / PEG_BP);
export const PEG = PEG_BP / 10000;

export type Correction = { id: string; kind: "refund_partial" | "refund" | "chargeback"; usdCents: number; aedFils: number; at: number };
/** One guest payment counted toward one period: payment → exactly one wallet + person (track) + period. */
export type GuestMatch = {
  payment: string; wallet: string; track: string; period: string;
  aedFils: number; usdCents: number; peg: number; at: number;
  /** the campaign of the payment (from its stored terms) */
  campaign?: number;
  /** the text the wallet signed, and its signature (base58) */
  message: string; signature: string;
  corrections: Correction[];
};

/** Why this guest payment cannot be counted toward this track's period, or null. */
export function matchProblem(x: { payment: PaymentRecord | null; owner: boolean; session: string | null; wallet: string; track: string; periodOk: boolean }): string | null {
  if (!x.payment) return "No such test payment.";
  if (!x.owner) return "Only the browser that made this test payment can count it toward a period.";
  if (!x.session || x.session !== x.wallet) return "Sign in with the wallet that holds the period first.";
  if (x.track !== "demo") return "This is test money: it can count only toward your practice (demo) period, never a personal one.";
  if (x.payment.terms.purpose !== "zakat") return "Only a payment made as zakat can count toward a zakat period.";
  if (x.payment.state !== "succeeded") return "Only a completed payment can count toward a period.";
  if (!x.periodOk) return "Your practice period is not due yet or has no fixed estimate.";
  return null;
}

/** The text the wallet signs for a match: what is matched to what. */
export const matchMessage = (m: Pick<GuestMatch, "payment" | "wallet" | "track" | "period" | "aedFils" | "usdCents" | "peg">) =>
  `WhiteDon: count test payment ${m.payment} (AED ${(m.aedFils / 100).toFixed(2)} = $${(m.usdCents / 100).toFixed(2)} at ${m.peg}) toward the ${m.track === "demo" ? "practice" : m.track} period ${m.period} of wallet ${m.wallet}. Test money only.`;

/**
 * New corrections for a matched payment, from its current state: each refund event and a chargeback
 * once. A correction restores only what is still counted, so the sum never passes the match.
 */
export function correctionsFor(m: GuestMatch, p: PaymentRecord, now = Math.floor(Date.now() / 1000)): Correction[] {
  const have = new Set(m.corrections.map((c) => c.id));
  const restored = m.corrections.reduce((t, c) => t + c.usdCents, 0);
  const out: Correction[] = [];
  const add = (c: Correction) => { if (!have.has(c.id) && c.usdCents > 0) { out.push(c); have.add(c.id); } };
  const left = () => m.usdCents - restored - out.reduce((t, c) => t + c.usdCents, 0);
  if (p.refundedFils > 0) {
    // what the refunds restore in total, in cents of this match; only the part not restored yet
    const refundedCents = Math.min(m.usdCents, Math.round((m.usdCents * Math.min(p.refundedFils, m.aedFils)) / m.aedFils));
    const byRefunds = m.corrections.filter((c) => c.kind !== "chargeback").reduce((t, c) => t + c.usdCents, 0);
    const full = p.refundedFils >= m.aedFils;
    add({ id: `refund:${p.refundedFils}`, kind: full ? "refund" : "refund_partial", usdCents: Math.min(left(), refundedCents - byRefunds), aedFils: p.refundedFils, at: now });
  }
  if (p.state === "chargeback") add({ id: "chargeback", kind: "chargeback", usdCents: left(), aedFils: m.aedFils, at: now });
  return out;
}

/** What matched guest payments still count (cents): paid minus corrections. */
export function guestNet(ms: GuestMatch[]) {
  const paid = ms.reduce((t, m) => t + m.usdCents, 0);
  const corrected = ms.reduce((t, m) => t + m.corrections.reduce((u, c) => u + c.usdCents, 0), 0);
  return { paidCents: paid, correctedCents: corrected, netCents: Math.max(0, paid - corrected) };
}

/**
 * Stores a match once per payment, under a lock: the same match again returns the stored one; a
 * different wallet, person or period for the same payment is refused.
 */
export async function claimOnce(io: { get(k: string): Promise<GuestMatch | null>; set(k: string, v: GuestMatch): Promise<void>; lock<T>(k: string, f: () => Promise<T>): Promise<T> }, key: string, m: GuestMatch): Promise<GuestMatch> {
  return io.lock(key, async () => {
    const cur = await io.get(key);
    if (cur) {
      if (cur.wallet === m.wallet && cur.track === m.track && cur.period === m.period && cur.payment === m.payment) return cur;
      throw new Error("This test payment is already counted toward another period, person or wallet.");
    }
    await io.set(key, m);
    return m;
  });
}

/**
 * A zakat gift that no saved receipt names, by its transaction's memos: no zakat memo = given on a
 * campaign page (mine); a zakat-wallet memo = the track it was prepared for. "zakat-once" records are
 * made only for someone else, so one that is not remembered any more is still never counted as mine.
 */
export function directClassOf(memos: string[], intents: { memo: string; track: string; demo?: boolean }[], demoTrack: string): DirectClass {
  const once = memos.filter((x) => x.startsWith("whitedon:zakat-once:"));
  const mine = memos.filter((x) => x.startsWith("whitedon:zakat:"));
  if (!once.length && !mine.length) return "page";
  const i = intents.find((x) => once.includes(x.memo) || mine.includes(x.memo));
  if (i) return i.demo || i.track === demoTrack ? "demo" : i.track === "me" ? "pending" : "other";
  return once.length ? "other" : "pending";
}

// ---------------------------------------------------------------- saving a receipt late
/** a record must be signed on chain within this many seconds of being prepared */
export const RECORD_WINDOW = 900;
/**
 * Whether a signed record is too old to save. A payment, a separate payment or a declaration is on
 * chain with its record's hash in the memo, so its record is compared with the transaction's own
 * block time: saving it a day later still works. Anything else is compared with now.
 */
export function recordTimeProblem(kind: string, recordAt: number, blockAt: number | null | undefined, now: number): string | null {
  const onChain = kind === "pay" || kind === "once" || kind === "declare" || kind === "fix";
  const ref = onChain ? blockAt : now;
  if (ref === null || ref === undefined) return "The transaction's time is not known yet. Try again in a moment.";
  return Math.abs(ref - recordAt) > RECORD_WINDOW ? "This record is too old; start again." : null;
}

// ---------------------------------------------------------------- a payment waiting for its receipt
export type PendingState = "landed" | "failed" | "expired" | "unknown";
/**
 * What happened to a signed transaction: landed (save its receipt), failed on chain, expired (never
 * landed and its blockhash can no longer land), or unknown (wait). Only failed and expired free the
 * page for a new payment.
 */
export function pendingState(status: { err: unknown } | null, blockHeight: number | null, lastValid: number | undefined): PendingState {
  if (status) return status.err ? "failed" : "landed";
  if (blockHeight !== null && lastValid !== undefined && blockHeight > lastValid) return "expired";
  return "unknown";
}
