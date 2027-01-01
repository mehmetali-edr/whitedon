// R03 settlement engine: one vault funding per donation, with crash recovery. No Next.js or store
// imports here: the store, the chain and the partner's signature come in as ports, so the same code
// runs on the server and in the tests (against a fake chain).
import { createHash, randomBytes } from "node:crypto";
import { type ChainSeen, MAX_TX_ATTEMPTS, giftProblems, holds, kindOf, memoOf, nextForTx, quoteProblem, takeLease, withBankEvent, type BankEvent, type GiftExpect, type GiftSeen, type Settlement, type SynthQuote, type TxAttempt } from "./model";

export type StorePort = {
  get(key: string): Promise<Settlement | null>;
  /** atomic read-modify-write of one key (a short lock; never held during network calls) */
  update(key: string, fn: (cur: Settlement | null) => Settlement | null): Promise<Settlement | null>;
};
export type Plan = { campaign: number; kind: 0 | 1; units: string; memo: string };
export type ChainPort = {
  program: string;
  cluster: string;
  partner: string;
  /** the campaign's PDA and its vault's token, read now */
  campaign(id: number): Promise<{ pda: string; mint: string }>;
  /** builds the donate transaction for the plan, signed by the partner; nothing is sent */
  build(plan: Plan): Promise<Omit<TxAttempt, "at">>;
  send(bytes: string): Promise<void>;
  seen(a: TxAttempt): Promise<ChainSeen>;
  /** null while the RPC cannot show it yet (lagging or failed read): not a mismatch */
  read(sig: string): Promise<GiftSeen | null>;
  /** the partner's test tokens (units of the campaign's token) and SOL (lamports) */
  balance(mint: string): Promise<{ units: bigint; lamports: number }>;
  /** waits a little for the chain (the tests pass a no-op) */
  pause(ms: number): Promise<void>;
};
export type PaymentFacts = { id: string; key: string; state: string; fund: "zakat" | "sadaqah"; campaign: number; grossFils: number; quote?: SynthQuote | null };

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const FINAL = new Set(["verified", "needs_review"]);
const FUNDABLE = new Set(["succeeded"]);
/** fees and the donation record's rent, with room: 0.005 SOL */
const MIN_LAMPORTS = 5_000_000;

export function settler(store: StorePort, chain: ChainPort, now: () => number = () => Math.floor(Date.now() / 1000)) {
  const note = (s: Settlement, text: string): Settlement => ({ ...s, events: [...s.events, { at: now(), note: text }], updatedAt: now() });

  /** Saves a change only while this worker still holds the lease. */
  const save = (key: string, holder: string, fn: (s: Settlement) => Settlement) =>
    store.update(key, (cur) => (cur && holds(cur, holder, now()) ? fn(cur) : cur));

  /** The first record: planned, with the quote the person confirmed. Made once per key. */
  async function planFor(p: PaymentFacts): Promise<Settlement | null> {
    const c = await chain.campaign(p.campaign);
    return store.update(p.key, (cur) => cur ?? {
      key: p.key, payment: p.id, id: randomBytes(16).toString("hex"), state: "planned", kind: kindOf(p.fund), campaign: p.campaign,
      program: chain.program, cluster: chain.cluster, mint: c.mint, partner: chain.partner, quote: p.quote!, attempts: [],
      events: [{ at: now(), note: `planned: ${p.quote?.units ?? "?"} token units for AED ${(p.grossFils / 100).toFixed(2)} (${p.fund})` }], createdAt: now(), updatedAt: now(),
    });
  }

  /**
   * Runs (or resumes) the settlement of a verified payment. Safe to call from every webhook, return
   * page and poll at once: one worker holds the lease, the others return the record as it stands.
   */
  async function settle(p: PaymentFacts): Promise<Settlement | null> {
    let s = await store.get(p.key);
    if (!s) {
      if (!FUNDABLE.has(p.state)) return null; // only a verified, completed payment is ever funded
      if (quoteProblem(p.quote, p.grossFils, now())) {
        // nothing planned without a valid quote: the person is asked again
        return null;
      }
      s = await planFor(p);
    }
    if (!s || s.payment !== p.id || FINAL.has(s.state)) return s;
    const holder = randomBytes(8).toString("hex");
    s = await store.update(p.key, (cur) => (cur ? takeLease(cur, holder, now()) ?? cur : cur));
    if (!holds(s, holder, now())) return s;
    try {
      for (let i = 0; i < 12 && s && !FINAL.has(s.state) && holds(s, holder, now()); i++) {
        const next = await step(s, p, holder);
        if (!next || next === "wait") break;
        s = next;
      }
    } finally {
      s = await store.update(p.key, (cur) => (cur && cur.lease?.holder === holder ? { ...cur, lease: undefined } : cur));
    }
    return s;
  }

  async function step(s: Settlement, p: PaymentFacts, holder: string): Promise<Settlement | null | "wait"> {
    if (s.state === "planned") {
      // the money must still be there, and the quote still valid, before anything is signed
      if (!FUNDABLE.has(p.state)) return save(s.key, holder, (x) => note({ ...x, state: "needs_review", review: `the payment is ${p.state} before the vault was funded: nothing was sent` }, "stopped: the payment changed before settlement"));
      const qp = quoteProblem(s.quote, p.grossFils, now());
      if (qp) { await save(s.key, holder, (x) => note({ ...x, blocked: qp }, "stopped: " + qp)); return "wait"; }
      // the partner's test wallet must hold the tokens and the fees first; a shortfall uses up no attempt
      const bal = await chain.balance(s.mint);
      const low = bal.units < BigInt(s.quote.units) ? `The settlement partner's test wallet has $${(Number(bal.units) / 1e6).toFixed(6)} in test tokens and this settlement needs $${(Number(s.quote.units) / 1e6).toFixed(6)}. It waits until the partner is topped up.` : bal.lamports < MIN_LAMPORTS ? "The settlement partner's test wallet is low on devnet SOL for fees. It waits until the partner is topped up." : null;
      if (low) { await save(s.key, holder, (x) => (x.blocked === low ? x : note({ ...x, blocked: low }, "waiting: " + low))); return "wait"; }
      if (s.attempts.length >= MAX_TX_ATTEMPTS) return save(s.key, holder, (x) => note({ ...x, state: "needs_review", review: "too many transactions failed" }, "needs review: too many failed transactions"));
      const built = await chain.build({ campaign: s.campaign, kind: s.kind, units: s.quote.units, memo: memoOf(sha(s.id)) });
      // the signature, the blockhash limit and the signed bytes are saved BEFORE anything is sent
      const a: TxAttempt = { ...built, at: now() };
      const signed = await save(s.key, holder, (x) => note({ ...x, state: "signed", blocked: undefined, attempts: [...x.attempts, a] }, `signed ${a.sig.slice(0, 8)}… (valid to block ${a.lastValid})`));
      if (!signed || signed.state !== "signed") return signed;
      await chain.send(a.bytes).catch(() => {});
      return save(s.key, holder, (x) => (x.state === "signed" ? note({ ...x, state: "submitted" }, "submitted") : x));
    }
    if (s.state === "signed" || s.state === "submitted") {
      const a = s.attempts[s.attempts.length - 1];
      const seen = await chain.seen(a);
      const d = nextForTx(a, seen);
      if (d === "wait") return "wait";
      if (d === "confirmed") return save(s.key, holder, (x) => note({ ...x, state: "confirmed", attempts: x.attempts.map((y) => (y.sig === a.sig ? { ...y, outcome: "landed" } : y)) }, `landed ${a.sig.slice(0, 8)}…`));
      if (d === "rebuild-failed" || d === "rebuild-expired") {
        // proven failed, or expired and never landed: only then a new transaction (e.g. another gift took the donation index)
        return save(s.key, holder, (x) => note({ ...x, state: "planned", attempts: x.attempts.map((y) => (y.sig === a.sig ? { ...y, outcome: d === "rebuild-failed" ? "failed" : "expired" } : y)) }, d === "rebuild-failed" ? `failed on chain ${a.sig.slice(0, 8)}…: building a new one` : `expired without landing ${a.sig.slice(0, 8)}…: building a new one`));
      }
      // still valid: the same bytes again, never a new transaction
      await chain.send(a.bytes).catch(() => {});
      await chain.pause(2000);
      const again = await chain.seen(a);
      if (!again.status && !(again.finalizedHeight !== null && again.finalizedHeight > a.lastValid)) return "wait";
      return s; // the next round decides
    }
    if (s.state === "confirmed") {
      const a = s.attempts.find((y) => y.outcome === "landed") ?? s.attempts[s.attempts.length - 1];
      const c = await chain.campaign(s.campaign);
      const x: GiftExpect = { program: s.program, cluster: s.cluster, mint: s.mint, campaignPda: c.pda, kind: s.kind, units: s.quote.units, signer: s.partner, memo: memoOf(sha(s.id)) };
      // verified only once finalized; until then it stays confirmed and the next look finishes it
      const fin = await chain.seen(a);
      if (fin.status?.confirmation !== "finalized") return "wait";
      const seen = await chain.read(a.sig);
      // not visible yet (lagging or failed RPC read, account not there yet): look again later
      if (!seen || !seen.donation || !seen.vaultMint) return "wait";
      const problems = giftProblems(x, seen);
      if (problems.length) return save(s.key, holder, (y) => note({ ...y, state: "needs_review", review: problems.join("; ") }, "needs review: " + problems.join("; ")));
      return save(s.key, holder, (y) => note({ ...y, state: "verified", verified: { at: now(), donation: seen.donation!.pda, sig: a.sig } }, "verified on chain: program, cluster, token, campaign, kind, amount, signer, donation record and memo"));
    }
    return null;
  }

  /** A9: a refund or chargeback at the bank, once per event; after funding it goes to review. */
  async function bankEvent(key: string, e: BankEvent) {
    return store.update(key, (cur) => (cur ? withBankEvent(cur, e) : cur));
  }

  /**
   * Called after every verification of a payment (return page, webhook, poll). AED only: nothing on
   * Solana, ever. Simulation: a completed payment is settled once; a refund or chargeback is recorded.
   */
  async function onPayment(p: PaymentFacts & { mode?: string; refundedFils?: number }) {
    if (p.mode !== "settlement_sim") return null;
    if (p.state === "refunded_partial" || p.state === "refunded" || p.state === "chargeback") {
      const cur = await store.get(p.key);
      if (!cur) return null;
      return bankEvent(p.key, { kind: p.state, fils: p.state === "chargeback" ? p.grossFils : p.refundedFils ?? 0, at: now() });
    }
    return settle(p);
  }

  return { settle, bankEvent, onPayment };
}
