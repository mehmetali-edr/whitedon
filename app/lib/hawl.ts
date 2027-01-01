// Zakat wallet: the hawl (one lunar year above nisab) and yearly receipts, kept as signed records.
// Every step is a memo transaction signed by the donor's own wallet ("whitedon:hawl-start:<sha>",
// "whitedon:hawl-check:<sha>", "whitedon:zakat:<sha>"), where sha = SHA-256 of the record. The
// payment itself goes through the WhiteDon program as zakat (kind 1), which only accepts zakat for
// eligible campaigns, in the same transaction as the receipt memo.
// Balances and nisab are declared by the donor (priced off chain): an estimate tool, not a fatwa.
import "server-only";
import { createHash } from "node:crypto";
import { PublicKey } from "@solana/web3.js";
import { campaignPda } from "./chain";
import { CALC_VERSION, FIXED_ESTIMATE, lockEstimate, matchSplits, periodHistory, periodSums, type DonationRec } from "./zakatMatch";
export { periodSums };
import type { DirectClass } from "./statement";
import { canonical, memoText } from "./memo";
import { checkWalletMemo, readMemo } from "./memoServer";
import { conn, keys, programAs } from "./server";
import { store, update, withKeyLock } from "./store";
import { fxRates } from "./fx";
import { payOutcome, recordTimeProblem } from "./zakatLink";
import { ZAKAT_SCOPE } from "./programScope";
import type { FxTable } from "./currency";

export type Madhhab = "hanafi" | "shafii" | "hanbali";
export const MADHHABS: Madhhab[] = ["hanafi", "shafii", "hanbali"];
/** A real period runs a lunar year (354 days) unless HAWL_SECONDS says otherwise; the 120-second
 *  year is ONLY for a hawl the donor explicitly started in demo mode. */
export const HAWL_SECS = Number(process.env.HAWL_SECONDS) || 354 * 86400;
export const DEMO_HAWL_SECS = 120;
export const secsOf = (h: { demo?: true } | null | undefined) => (h?.demo ? DEMO_HAWL_SECS : HAWL_SECS);

export type Check = { at: number; balance: number; nisab: number; tx: string; broke?: boolean };
/** demo: started with "demo wealth" (labelled test numbers); only such a hawl may be fast-forwarded. */
/** One zakat period. estimate: the latest 2.5% the donor's calculation gave for it (dollars).
 *  declaredStart: the donor set the period's start date themself (e.g. their usual zakat date). */
export type Hawl = { madhhab: Madhhab; startedAt: number; startTx: string; balance: number; nisab: number; checks: Check[]; demo?: true; estimate?: number; declaredStart?: true; closedAt?: number; assessment?: Assessment };
/** The period's assessment, fixed with its first payment or declaration and never overwritten after.
 *  It stays on the server with the donor's private records (never on chain, in a URL or a log).
 *  Verified, declared and remaining amounts are worked out from the receipts (periodSums), not stored. */
export type Assessment = {
  period: string; person: string; at: number; wealth: number; nisab: number; nisabMethod?: "gold" | "goldTr" | "silver";
  madhhab: Madhhab; result: number; rate: "2.5%"; version: string;
  /** where each metal price came from when it was made (lib/metalPricing) */
  prices?: { gold: string; silver: string };
  /** R02: the signed transaction that fixed it without a payment (kind "fix") */
  fixTx?: string;
};
/** donation: the on-chain donation record this split created (read from the verified transaction);
 *  mint: the asset it was paid in. Older receipts have neither. campaign 0 = paid outside WhiteDon. */
export type Split = { campaign: number; amount: number; kind: "zakat" | "sadaqah"; donation?: string; mint?: string };
/** period: the startTx of the period it pays. declared: a payment made outside WhiteDon that the
 *  donor declared (signed, but not verified against a donation record). */
/** fx: the exchange rates of the day it was recorded, kept so a later report is never restated at a new rate */
/** once: a separate payment (no period), made for someone else from /zakat/pay. review: a payment already on
 *  chain whose period changed before it was saved: shown, counted nowhere (reviewPeriod = the period it named). */
export type ZakatReceipt = { year: number; zakat: number; sadaqah: number; splits: Split[]; madhhab: Madhhab; tx: string; at: number; niyyah: true; onBehalf?: true; period?: string; declared?: true; note?: string; fx?: FxTable; demo?: true; once?: true; review?: string; reviewPeriod?: string };
export type ZakatState = { hawl: Hawl | null; receipts: ZakatReceipt[]; periods?: Hawl[]; ended?: { at: number; reason: string } };

/** person: zakat paid for someone else (wakalah) is kept apart under an anonymous hash (lib/people);
 *  onBehalf: the donor confirmed it is given with that person's permission and intention. */
/** once: a separate zakat payment made for someone else on /zakat/pay, tied to no period (R02) */
type Kind = "start" | "check" | "pay" | "declare" | "once" | "fix";
type Rec = { kind: Kind; wallet: string; at: number; madhhab: Madhhab; balance: number; nisab: number; splits?: Split[]; year?: number; niyyah?: true; demo?: true; person?: string; onBehalf?: true; estimate?: number; startAt?: number; period?: string; note?: string; basis?: "gold" | "goldTr" | "silver"; prices?: { gold: string; silver: string } };

const PERSON = /^[0-9a-f]{64}$/;
/** A separate demo track per wallet: its own demo period and demo receipts, apart from the real records. */
export const DEMO_TRACK = "demo";
export const personOf = (p: unknown) => (typeof p === "string" && (PERSON.test(p) || p === DEMO_TRACK) ? p : undefined);
/** someone else's zakat (wakalah), not the demo track */
const isOther = (p?: string) => !!p && p !== DEMO_TRACK;
/** ZAKAT_SCOPE: empty on the live program; a preview on a test program keeps its own records */
const key = (w: string, person?: string) => ZAKAT_SCOPE + "zakat:" + w + (person ? ":" + person : "");
const txKey = (sig: string) => ZAKAT_SCOPE + "zakat-tx:" + sig;
const sha = (r: Rec) => createHash("sha256").update(canonical(r)).digest("hex");
const tag = { start: "hawl-start", check: "hawl-check", pay: "zakat", declare: "zakat-declared", once: "zakat-once", fix: "zakat-fixed" } as const;
export const memoFor = (r: Rec) => memoText(tag[r.kind], sha(r));

export async function zakatState(wallet: string, person?: string): Promise<ZakatState> {
  return (await store.get<ZakatState>(key(wallet, person))) ?? { hawl: null, receipts: [] };
}
const c = (x: number) => Math.round(x * 100);
export function hawlView(s: ZakatState, now = Math.floor(Date.now() / 1000)) {
  const secs = secsOf(s.hawl);
  const left = s.hawl ? Math.max(0, s.hawl.startedAt + secs - now) : null;
  return { ...s, hawlSecs: secs, secondsLeft: left, complete: left === 0, period: periodSums(s), history: periodHistory(s) };
}

const num = (x: unknown) => Math.max(0, Math.round(Number(x) * 100) / 100 || 0);

/** Step 1: the record to sign (the browser puts `memo` in a transaction from the donor's wallet). */
export async function prepare(b: { kind?: string; wallet?: string; madhhab?: string; balance?: unknown; nisab?: unknown; splits?: Split[]; niyyah?: boolean; demo?: boolean; person?: unknown; onBehalf?: boolean; estimate?: unknown; startAt?: unknown; amount?: unknown; note?: unknown; basis?: unknown; prices?: { gold?: unknown; silver?: unknown } | null; valuation?: unknown }) {
  const wallet = String(b.wallet ?? "");
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet)) throw new Error("Connect your wallet.");
  const kind: Kind = b.kind === "check" ? "check" : b.kind === "pay" ? "pay" : b.kind === "declare" ? "declare" : b.kind === "once" ? "once" : b.kind === "fix" ? "fix" : "start";
  const person = personOf(b.person);
  if (b.person !== undefined && b.person !== null && !person) throw new Error("Unknown person.");
  const s = await zakatState(wallet, person);
  // the school is the person's choice: a new period needs one, and WhiteDon never fills one in
  const picked = kind === "start" ? MADHHABS.find((m) => m === b.madhhab) : s.hawl?.madhhab;
  if (kind === "start" && !picked) throw new Error("Choose your school (madhhab) first.");
  const madhhab = picked ?? "hanafi"; // only for records of a period started before schools were required
  const rec: Rec = { kind, wallet, at: Math.floor(Date.now() / 1000), madhhab, balance: num(b.balance), nisab: num(b.nisab) };
  // demo periods live on their own track only, so a demo can never touch a personal period
  if (kind === "start" && b.demo === true && person !== DEMO_TRACK) throw new Error("Demo periods are kept apart: switch to “Practice with test money”.");
  if (kind === "start" && person === DEMO_TRACK) rec.demo = true;
  if (person) rec.person = person;
  if (kind === "once") {
    // a separate payment for someone else: no period is needed or touched, and it is kept under that person
    if (!isOther(person)) throw new Error("A separate payment for yourself needs no record: pay it as a one-time gift.");
    if (b.niyyah !== true) throw new Error("Confirm your intention (niyyah) to pay zakat first.");
    if (b.onBehalf !== true) throw new Error("Confirm that you give this with their permission and intention (niyyah).");
    const x = (b.splits ?? [])[0];
    if ((b.splits ?? []).length !== 1 || !x || !/^\d{1,12}(\.\d{1,2})?$/.test(String(x.amount)) || !(Math.round(Number(x.campaign)) > 0)) throw new Error("Choose one campaign and an amount.");
    Object.assign(rec, { splits: [{ campaign: Math.round(Number(x.campaign)), amount: num(x.amount), kind: "zakat" as const }], niyyah: true, onBehalf: true });
    const memo = memoFor(rec);
    await rememberIntent(wallet, { memo, track: person!, demo: false, at: rec.at });
    return { record: rec, memo };
  }
  if (kind !== "start" && !s.hawl) throw new Error("Start your hawl first.");
  if (kind === "start" && s.hawl && !hawlView(s).complete) throw new Error("Your current period is still running.");
  if (kind === "start" && rec.balance < rec.nisab) throw new Error("Your wealth is below nisab, so no hawl starts. Sadaqah is always welcome.");
  if (kind === "start" && b.startAt !== undefined && b.startAt !== null && !rec.demo) {
    // the donor's own period date (declared): up to one year back, never in the future
    const t = Math.floor(Number(b.startAt));
    if (!(t > rec.at - HAWL_SECS && t <= rec.at)) throw new Error("Pick a start date within the last year.");
    rec.startAt = t;
  }
  if (kind === "fix") {
    // fixes the period's amount without paying: one signed memo, no receipt (then /zakat/pay can count toward it)
    if (!hawlView(s).complete) throw new Error("Your hawl is not complete yet.");
    if (s.hawl!.estimate && s.hawl!.estimate > 0) throw new Error(FIXED_ESTIMATE(s.hawl!.estimate));
    if (b.valuation !== "complete") throw new Error("Some prices are missing, so this estimate is not complete. It cannot be fixed as the period's amount: wait for live prices or enter the price yourself.");
    const est = lockEstimate(undefined, num(b.estimate), rec.balance);
    if (est === undefined) throw new Error("There is no zakat to fix for this period.");
    rec.estimate = est;
    if (b.basis === "gold" || b.basis === "goldTr" || b.basis === "silver") rec.basis = b.basis;
    if (b.prices && typeof b.prices === "object") rec.prices = { gold: String(b.prices.gold ?? "unknown").slice(0, 20), silver: String(b.prices.silver ?? "unknown").slice(0, 20) };
    rec.period = s.hawl!.startTx;
    return { record: rec, memo: memoFor(rec) };
  }
  if (kind === "pay" || kind === "declare") {
    // the first estimate of a period is checked against the declared wealth and then fixed: later
    // payments use the fixed one, whatever the balance is now (paying lowers it) - lib/zakatMatch
    const first = !(s.hawl!.estimate && s.hawl!.estimate > 0);
    if (first && b.valuation === "incomplete" && num(b.estimate) > 0) throw new Error("Some prices are missing, so this estimate is not complete. It cannot be fixed as the period's amount: wait for live prices or enter the price yourself.");
    const est = lockEstimate(s.hawl!.estimate, num(b.estimate), rec.balance);
    if (est !== undefined) rec.estimate = est;
    if (first && est !== undefined) {
      if (b.basis === "gold" || b.basis === "goldTr" || b.basis === "silver") rec.basis = b.basis;
      if (b.prices && typeof b.prices === "object") rec.prices = { gold: String(b.prices.gold ?? "unknown").slice(0, 20), silver: String(b.prices.silver ?? "unknown").slice(0, 20) };
    }
    rec.period = s.hawl!.startTx;
  }
  if (kind === "declare") {
    const amount = num(b.amount);
    if (amount <= 0) throw new Error("Enter the amount you paid.");
    if (b.niyyah !== true) throw new Error("Confirm it was paid as zakat with intention (niyyah).");
    if (isOther(person) && b.onBehalf !== true) throw new Error("Confirm that you give this with their permission and intention (niyyah).");
    if (isOther(person)) rec.onBehalf = true;
    Object.assign(rec, { splits: [{ campaign: 0, amount, kind: "zakat" as const }], niyyah: true, note: String(b.note ?? "").slice(0, 80) });
  }
  if (kind === "pay") {
    if (!hawlView(s).complete) throw new Error("Your hawl is not complete yet.");
    if (b.niyyah !== true) throw new Error("Confirm your intention (niyyah) to pay zakat first.");
    if (isOther(person) && b.onBehalf !== true) throw new Error("Confirm that you give this with their permission and intention (niyyah).");
    if (isOther(person)) rec.onBehalf = true;
    const raw = b.splits ?? [];
    // the same checks as the payment plan in the browser (lib/zakatAllocation): no silent cuts
    if (raw.length > MAX_SPLITS) throw new Error(`One payment can reach at most ${MAX_SPLITS} campaigns. Pay the rest in a second payment.`);
    for (const x of raw) if (!/^\d{1,12}(\.\d{1,2})?$/.test(String(x.amount))) throw new Error("Amounts must be positive dollars with at most two decimals.");
    const splits = raw.map((x) => ({ campaign: Math.round(Number(x.campaign)), amount: num(x.amount), kind: x.kind === "sadaqah" ? "sadaqah" as const : "zakat" as const })).filter((x) => x.amount > 0);
    if (!splits.some((x) => x.kind === "zakat")) throw new Error("Choose at least one zakat amount.");
    if (splits.some((x) => !(x.campaign > 0))) throw new Error("Every amount needs a campaign.");
    Object.assign(rec, { splits, year: s.receipts.length + 1, niyyah: true });
  }
  const memo = memoFor(rec);
  // P0-02: remember which track this payment is for until its receipt is saved, so a payment whose
  // receipt never arrives is found by its memo (exactly), not guessed by amount or time
  if (kind === "pay") await rememberIntent(wallet, { memo, track: person ?? "me", demo: !!s.hawl?.demo, at: rec.at });
  return { record: rec, memo };
}

/** most campaigns one zakat payment can reach (the program's transaction size) */
export const MAX_SPLITS = 8;

type Intent = { memo: string; track: string; demo: boolean; at: number };
const intentKey = (w: string) => ZAKAT_SCOPE + "zakat-intent:" + w;
async function rememberIntent(wallet: string, i: Intent) {
  await update<Intent[]>(intentKey(wallet), [], (xs) => [...xs.filter((x) => x.memo !== i.memo && i.at - x.at < 30 * 86400), i].slice(-50));
}
async function forgetIntent(wallet: string, memo: string) {
  await update<Intent[]>(intentKey(wallet), [], (xs) => xs.filter((x) => x.memo !== memo));
}

/**
 * P0-02: for zakat gifts (kind 1) of this wallet that no receipt names, read each one's transaction:
 * no zakat-wallet memo = given on a campaign page; a memo of a remembered payment = that track's
 * (demo, this person, someone else) payment whose receipt was not saved. Settled answers are kept.
 */
export async function classifyDirect(wallet: string, pdas: string[]): Promise<Record<string, DirectClass>> {
  const intents = (await store.get<Intent[]>(intentKey(wallet))) ?? [];
  const out: Record<string, DirectClass> = {};
  for (const pda of pdas.slice(0, 30)) {
    const ck = ZAKAT_SCOPE + "zakat-class:" + pda;
    const known = await store.get<DirectClass>(ck);
    if (known) { out[pda] = known; continue; }
    const sigs = await conn.getSignaturesForAddress(new PublicKey(pda), { limit: 10 }).catch(() => null);
    const first = sigs?.at(-1)?.signature;
    if (!first) continue; // not readable now: the statement keeps it out of the total
    const m = await readMemo(first);
    if (!m) continue;
    const memos = m.memos.filter((x) => x.startsWith("whitedon:zakat:"));
    if (!memos.length) { out[pda] = "page"; await store.set(ck, "page"); continue; }
    const i = intents.find((x) => memos.includes(x.memo));
    const cls: DirectClass = !i ? "pending" : i.demo || i.track === DEMO_TRACK ? "demo" : i.track === "me" ? "pending" : "other";
    out[pda] = cls;
    if (cls === "demo" || cls === "other") await store.set(ck, cls);
  }
  return out;
}

/** Step 2: the donor's wallet signed it; we read the transaction from Solana and apply the rule. */
export async function commit(b: { record?: Rec; sig?: unknown }) {
  const r = b.record;
  if (!r || !r.wallet || !["start", "check", "pay", "declare", "once", "fix"].includes(r.kind)) throw new Error("No record.");
  const sig = String(b.sig);
  const person = personOf(r.person);
  // saving the same signed transaction again changes nothing (one payment, one record)
  const before = await zakatState(r.wallet, person);
  if (before.receipts.some((x) => x.tx === sig) || before.hawl?.startTx === sig || before.hawl?.checks.some((x) => x.tx === sig) || before.periods?.some((p) => p.startTx === sig) || before.hawl?.assessment?.fixTx === sig) return hawlView(before);
  const m = await checkWalletMemo(b.sig, r.wallet, memoFor(r));
  // R02: a payment's record is timed by its own block (its hash is in the signed memo), so a receipt
  // saved late is still kept; other records keep the check against now
  const late = recordTimeProblem(r.kind, r.at, m.at, Math.floor(Date.now() / 1000));
  if (late) throw new Error(late);
  // one writer per transaction and per donor + person at a time: two saves cannot overwrite each
  // other, and one transaction is never recorded for two people
  return withLock(txKey(sig), () => withLock(key(r.wallet, person), async () => {
  const s = await zakatState(r.wallet, person);
  if (s.receipts.some((x) => x.tx === sig)) return hawlView(s);
  const owner = await store.get<string>(txKey(sig));
  if (owner && owner !== key(r.wallet, person)) throw new Error("This transaction is already recorded for another person or period.");
  if (r.kind === "start") {
    if (s.hawl) {
      if (!hawlView(s).complete) throw new Error("Your current period is still running.");
      s.periods = [...(s.periods ?? []), { ...s.hawl, closedAt: m.at }];
    }
    s.hawl = { madhhab: r.madhhab, startedAt: r.startAt ?? m.at, startTx: sig, balance: r.balance, nisab: r.nisab, checks: [], ...(r.demo ? { demo: true as const } : {}), ...(r.startAt ? { declaredStart: true as const } : {}) };
    delete s.ended;
  } else if (r.kind === "check") {
    if (!s.hawl) throw new Error("No hawl running.");
    // Shafi'i and Hanbali: dropping below nisab during the year stops the hawl.
    // Hanafi: only the start and end of the year matter; only a total loss stops it.
    const broke = s.hawl.madhhab === "hanafi" ? r.balance <= 0 : r.balance < r.nisab;
    s.hawl.checks.push({ at: m.at, balance: r.balance, nisab: r.nisab, tx: sig, broke });
    if (broke) {
      s.ended = { at: m.at, reason: s.hawl.madhhab === "hanafi" ? "All zakatable wealth was lost, so the hawl ended." : "Wealth fell below nisab during the year, so the hawl ended (Shafi'i / Hanbali rule)." };
      s.hawl = null;
    }
  } else if (r.kind === "declare") {
    if (!s.hawl || s.hawl.startTx !== r.period) throw new Error("This period has changed; start again.");
    fixAssessment(s.hawl, r, person, m.at);
    const amount = r.splits?.[0]?.amount ?? 0;
    const fx = await fxRates();
    s.receipts.push({ year: periodYear(s), zakat: amount, sadaqah: 0, splits: r.splits ?? [], madhhab: s.hawl.madhhab, tx: sig, at: m.at, niyyah: true, period: r.period, declared: true, ...(fx ? { fx } : {}), ...(r.note ? { note: r.note } : {}), ...(r.onBehalf ? { onBehalf: true as const } : {}), ...(s.hawl.demo ? { demo: true as const } : {}) });
  } else if (r.kind === "fix") {
    if (s.hawl?.assessment?.fixTx === sig) return hawlView(s);
    if (!s.hawl || s.hawl.startTx !== r.period) throw new Error("This period has changed; start again.");
    if (s.hawl.estimate && s.hawl.estimate > 0) throw new Error(FIXED_ESTIMATE(s.hawl.estimate));
    fixAssessment(s.hawl, r, person, m.at);
    if (s.hawl.assessment) s.hawl.assessment.fixTx = sig;
  } else if (r.kind === "once") {
    const splits = await verifiedSplits(sig, r.wallet, r.splits ?? []);
    const fx = await fxRates();
    const zk = splits.filter((x) => x.kind === "zakat").reduce((t, x) => t + c(x.amount), 0) / 100;
    s.receipts.push({ year: periodYear(s), zakat: zk, sadaqah: 0, splits, madhhab: s.hawl?.madhhab ?? r.madhhab, tx: sig, at: m.at, niyyah: true, once: true, onBehalf: true, ...(fx ? { fx } : {}) });
  } else {
    // R02: the payment is already on chain, so it is never dropped: a changed or unfinished period
    // keeps it as "needs review", counted nowhere, instead of an error that loses it
    const out = payOutcome(s, r, !!s.hawl && hawlView(s).complete);
    // Reconcile every split with a donation record in this exact transaction: donor, campaign,
    // kind (zakat 1 / gift 0), asset and amount. Nothing is matched by amount or time across txs.
    const splits = await verifiedSplits(sig, r.wallet, r.splits ?? []);
    if (out.review) {
      const fx = await fxRates();
      const zk = splits.filter((x) => x.kind === "zakat").reduce((t, x) => t + c(x.amount), 0) / 100;
      const sq = splits.filter((x) => x.kind === "sadaqah").reduce((t, x) => t + c(x.amount), 0) / 100;
      s.receipts.push({ year: periodYear(s), zakat: zk, sadaqah: sq, splits, madhhab: s.hawl?.madhhab ?? r.madhhab, tx: sig, at: m.at, niyyah: true, review: out.review, ...(r.period ? { reviewPeriod: r.period } : {}), ...(fx ? { fx } : {}), ...(r.onBehalf ? { onBehalf: true as const } : {}), ...(r.person === DEMO_TRACK ? { demo: true as const } : {}) });
      await store.set(key(r.wallet, person), s);
      await store.set(txKey(sig), key(r.wallet, person));
      await forgetIntent(r.wallet, memoFor(r));
      return hawlView(s);
    }
    if (!s.hawl) throw new Error("Your hawl is not complete yet.");
    const cs = (k: Split["kind"]) => splits.filter((x) => x.kind === k).reduce((t, x) => t + c(x.amount), 0) / 100;
    fixAssessment(s.hawl, r, person, m.at);
    const fx = await fxRates();
    s.receipts.push({ year: periodYear(s), zakat: cs("zakat"), sadaqah: cs("sadaqah"), splits, madhhab: s.hawl.madhhab, tx: sig, at: m.at, niyyah: true, period: r.period, ...(fx ? { fx } : {}), ...(r.onBehalf ? { onBehalf: true as const } : {}), ...(s.hawl.demo ? { demo: true as const } : {}) });
    // a payment does NOT start the next period: the donor starts it when they choose
  }
  await store.set(key(r.wallet, person), s);
  if (r.kind === "pay" || r.kind === "declare" || r.kind === "once") await store.set(txKey(sig), key(r.wallet, person));
  if (r.kind === "pay" || r.kind === "once") await forgetIntent(r.wallet, memoFor(r));
  return hawlView(s);
  }));
}

/** The first estimate of a period is kept with its assessment; a later, different one never replaces it
 *  (a payment already on chain is still recorded: prepare refuses a different estimate up front). */
function fixAssessment(h: Hawl, r: Rec, person: string | undefined, at: number) {
  if (h.estimate && h.estimate > 0) return;
  if (!r.estimate) return;
  h.estimate = r.estimate;
  h.assessment = { period: h.startTx, person: person ?? "me", at, wealth: r.balance, nisab: r.nisab, ...(r.basis ? { nisabMethod: r.basis } : {}), madhhab: h.madhhab, result: r.estimate, rate: "2.5%", version: CALC_VERSION, ...(r.prices ? { prices: r.prices } : {}) };
}

/** the period's number for this donor + person: 1 for the first period */
const periodYear = (s: ZakatState) => (s.periods?.length ?? 0) + 1;

const withLock = withKeyLock;

async function verifiedSplits(sig: string, wallet: string, splits: Split[]): Promise<Split[]> {
  const tx = await conn.getTransaction(sig, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
  if (!tx || tx.meta?.err) throw new Error("The payment transaction failed or was not found.");
  const ks = tx.transaction.message.getAccountKeys().staticAccountKeys;
  const p = programAs(keys.org);
  const infos = await conn.getMultipleAccountsInfo(ks, "confirmed");
  const recs: DonationRec[] = [];
  const mints = new Map<string, string>();
  for (let i = 0; i < ks.length; i++) {
    const a = infos[i];
    if (!a || !a.owner.equals(p.programId)) continue;
    // the coder checks each account's type (discriminator) before decoding
    try {
      const d = p.coder.accounts.decode("donation", a.data);
      recs.push({ pda: ks[i].toBase58(), campaign: d.campaign.toBase58(), donor: d.donor.toBase58(), units: BigInt(d.amount.toString()), kind: d.kind });
      continue;
    } catch {}
    try { mints.set(ks[i].toBase58(), p.coder.accounts.decode("campaign", a.data).mint.toBase58()); } catch {}
  }
  return matchSplits(splits, recs, wallet, (id) => mints.get(campaignPda(id).toBase58()));
}


/** Demo only: move a demo hawl (started with labelled demo wealth) to the end of its year. Real hawls keep real time. */
export async function fastForward(wallet: string, person?: string) {
  const s = await zakatState(wallet, person);
  if (!s.hawl) throw new Error("Start your hawl first.");
  if (!s.hawl.demo) throw new Error("Only a demo hawl can be fast-forwarded. A real hawl runs its full lunar year.");
  s.hawl.startedAt = Math.min(s.hawl.startedAt, Math.floor(Date.now() / 1000) - DEMO_HAWL_SECS);
  await store.set(key(wallet, person), s);
  return hawlView(s);
}
