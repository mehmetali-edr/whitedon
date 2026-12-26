// Zakat wallet: the hawl (one lunar year above nisab) and yearly receipts, kept as signed records.
// Every step is a memo transaction signed by the donor's own wallet ("whitedon:hawl-start:<sha>",
// "whitedon:hawl-check:<sha>", "whitedon:zakat:<sha>"), where sha = SHA-256 of the record. The
// payment itself goes through the WhiteDon program as zakat (kind 1), which only accepts zakat for
// eligible campaigns, in the same transaction as the receipt memo.
// Balances and nisab are declared by the donor (priced off chain): an estimate tool, not a fatwa.
import "server-only";
import { createHash } from "node:crypto";
import { campaignPda } from "./chain";
import { canonical, memoText } from "./memo";
import { checkWalletMemo } from "./memoServer";
import { conn } from "./server";
import { store } from "./store";

export type Madhhab = "hanafi" | "shafii" | "hanbali";
export const MADHHABS: Madhhab[] = ["hanafi", "shafii", "hanbali"];
/** Demo fast mode: a "lunar year" of 120 s unless HAWL_SECONDS is set (354 days = 30585600). */
export const HAWL_SECS = Number(process.env.HAWL_SECONDS) || 120;

export type Check = { at: number; balance: number; nisab: number; tx: string; broke?: boolean };
/** demo: started with "demo wealth" (labelled test numbers); only such a hawl may be fast-forwarded. */
export type Hawl = { madhhab: Madhhab; startedAt: number; startTx: string; balance: number; nisab: number; checks: Check[]; demo?: true };
export type Split = { campaign: number; amount: number; kind: "zakat" | "sadaqah" };
export type ZakatReceipt = { year: number; zakat: number; sadaqah: number; splits: Split[]; madhhab: Madhhab; tx: string; at: number; niyyah: true; onBehalf?: true };
export type ZakatState = { hawl: Hawl | null; receipts: ZakatReceipt[]; ended?: { at: number; reason: string } };

/** person: zakat paid for someone else (wakalah) is kept apart under an anonymous hash (lib/people);
 *  onBehalf: the donor confirmed it is given with that person's permission and intention. */
type Rec = { kind: "start" | "check" | "pay"; wallet: string; at: number; madhhab: Madhhab; balance: number; nisab: number; splits?: Split[]; year?: number; niyyah?: true; demo?: true; person?: string; onBehalf?: true };

const PERSON = /^[0-9a-f]{64}$/;
export const personOf = (p: unknown) => (typeof p === "string" && PERSON.test(p) ? p : undefined);
const key = (w: string, person?: string) => "zakat:" + w + (person ? ":" + person : "");
const sha = (r: Rec) => createHash("sha256").update(canonical(r)).digest("hex");
const tag = { start: "hawl-start", check: "hawl-check", pay: "zakat" } as const;
export const memoFor = (r: Rec) => memoText(tag[r.kind], sha(r));

export async function zakatState(wallet: string, person?: string): Promise<ZakatState> {
  return (await store.get<ZakatState>(key(wallet, person))) ?? { hawl: null, receipts: [] };
}
export function hawlView(s: ZakatState, now = Math.floor(Date.now() / 1000)) {
  const left = s.hawl ? Math.max(0, s.hawl.startedAt + HAWL_SECS - now) : null;
  return { ...s, hawlSecs: HAWL_SECS, secondsLeft: left, complete: left === 0 };
}

const num = (x: unknown) => Math.max(0, Math.round(Number(x) * 100) / 100 || 0);

/** Step 1: the record to sign (the browser puts `memo` in a transaction from the donor's wallet). */
export async function prepare(b: { kind?: string; wallet?: string; madhhab?: string; balance?: unknown; nisab?: unknown; splits?: Split[]; niyyah?: boolean; demo?: boolean; person?: unknown; onBehalf?: boolean }) {
  const wallet = String(b.wallet ?? "");
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet)) throw new Error("Connect your wallet.");
  const kind = b.kind === "check" ? "check" : b.kind === "pay" ? "pay" : "start";
  const person = personOf(b.person);
  if (b.person !== undefined && b.person !== null && !person) throw new Error("Unknown person.");
  const s = await zakatState(wallet, person);
  const madhhab = (kind === "start" ? MADHHABS.find((m) => m === b.madhhab) : s.hawl?.madhhab) ?? "hanafi";
  const rec: Rec = { kind, wallet, at: Math.floor(Date.now() / 1000), madhhab, balance: num(b.balance), nisab: num(b.nisab) };
  if (kind === "start" && b.demo === true) rec.demo = true;
  if (person) rec.person = person;
  if (kind !== "start" && !s.hawl) throw new Error("Start your hawl first.");
  if (kind === "start" && rec.balance < rec.nisab) throw new Error("Your wealth is below nisab, so no hawl starts. Sadaqah is always welcome.");
  if (kind === "pay") {
    if (!hawlView(s).complete) throw new Error("Your hawl is not complete yet.");
    if (b.niyyah !== true) throw new Error("Confirm your intention (niyyah) to pay zakat first.");
    if (person && b.onBehalf !== true) throw new Error("Confirm that you give this with their permission and intention (niyyah).");
    if (person) rec.onBehalf = true;
    const splits = (b.splits ?? []).map((x) => ({ campaign: Math.round(Number(x.campaign)), amount: num(x.amount), kind: x.kind === "sadaqah" ? "sadaqah" as const : "zakat" as const })).filter((x) => x.amount > 0).slice(0, 8);
    if (!splits.some((x) => x.kind === "zakat")) throw new Error("Choose at least one zakat amount.");
    Object.assign(rec, { splits, year: s.receipts.length + 1, niyyah: true });
  }
  return { record: rec, memo: memoFor(rec) };
}

/** Step 2: the donor's wallet signed it; we read the transaction from Solana and apply the rule. */
export async function commit(b: { record?: Rec; sig?: unknown }) {
  const r = b.record;
  if (!r || !r.wallet || !["start", "check", "pay"].includes(r.kind)) throw new Error("No record.");
  if (Math.abs(Date.now() / 1000 - r.at) > 900) throw new Error("This record is too old; start again.");
  const m = await checkWalletMemo(b.sig, r.wallet, memoFor(r));
  const sig = String(b.sig);
  const person = personOf(r.person);
  const s = await zakatState(r.wallet, person);
  if (r.kind === "start") {
    s.hawl = { madhhab: r.madhhab, startedAt: m.at, startTx: sig, balance: r.balance, nisab: r.nisab, checks: [], ...(r.demo ? { demo: true as const } : {}) };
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
  } else {
    if (!s.hawl || !hawlView(s).complete) throw new Error("Your hawl is not complete yet.");
    // The same transaction must carry the zakat donations to each campaign named in the record.
    const tx = await conn.getTransaction(sig, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
    const keys = new Set(tx?.transaction.message.getAccountKeys().staticAccountKeys.map((k) => k.toBase58()) ?? []);
    for (const x of r.splits ?? []) if (!keys.has(campaignPda(x.campaign).toBase58())) throw new Error("The payment does not include every campaign in the receipt.");
    const zakat = (r.splits ?? []).filter((x) => x.kind === "zakat").reduce((t, x) => t + x.amount, 0);
    const sadaqah = (r.splits ?? []).filter((x) => x.kind === "sadaqah").reduce((t, x) => t + x.amount, 0);
    s.receipts.push({ year: r.year ?? s.receipts.length + 1, zakat, sadaqah, splits: r.splits ?? [], madhhab: s.hawl.madhhab, tx: sig, at: m.at, niyyah: true, ...(r.onBehalf ? { onBehalf: true as const } : {}) });
    // The next hawl starts with this payment.
    s.hawl = { ...s.hawl, startedAt: m.at, startTx: sig, checks: [] };
  }
  await store.set(key(r.wallet, person), s);
  return hawlView(s);
}


/** Demo only: move a demo hawl (started with labelled demo wealth) to the end of its year. Real hawls keep real time. */
export async function fastForward(wallet: string, person?: string) {
  const s = await zakatState(wallet, person);
  if (!s.hawl) throw new Error("Start your hawl first.");
  if (!s.hawl.demo) throw new Error("Only a demo hawl can be fast-forwarded. A real hawl runs its full lunar year.");
  s.hawl.startedAt = Math.min(s.hawl.startedAt, Math.floor(Date.now() / 1000) - HAWL_SECS);
  await store.set(key(wallet, person), s);
  return hawlView(s);
}
