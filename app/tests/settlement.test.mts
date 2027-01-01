// R03 settlement simulation. Chain cases run against a FAKE chain (tests/settlement.test.mts FakeChain):
// an in-memory ledger with donation indexes, block heights, lost and failed transactions.
import test from "node:test";
import assert from "node:assert/strict";
import { GENESIS, clusterOf, giftProblems, markPaid, publicGift, quoteProblem, retryProblem, simProblem, synthQuote, timeline, unitsOfFils, withBankEvent, type Intent, type Settlement, type GiftSeen } from "../lib/settlement/model.ts";
import { settler, type ChainPort, type Plan, type StorePort } from "../lib/settlement/engine.ts";

const LIVE = "Gu1yUXDiByD1bJc32mCkzHESejatt8qFYgDcfuU3RGdu", TESTP = "4Tdr913yzFNB2XS9vbdLEVqGttYYgNwQHhbePNqhPxDX";

function memStore(): StorePort & { m: Map<string, Settlement>; failOn?: (s: Settlement) => boolean; dead?: boolean } {
  const m = new Map<string, Settlement>();
  const st: StorePort & { m: Map<string, Settlement>; failOn?: (s: Settlement) => boolean; dead?: boolean } = {
    m,
    async get(k) { return structuredClone(m.get(k) ?? null); },
    async update(k, fn) {
      const next = fn(structuredClone(m.get(k) ?? null));
      if (st.dead || (next && st.failOn?.(next))) { st.dead = true; throw new Error("process stopped"); } // a stopped process writes nothing more
      if (next) m.set(k, structuredClone(next));
      return structuredClone(next);
    },
  };
  return st;
}

type Tx = { plan: Plan; idx: number; lastValid: number; result?: "ok" | "err" };
class FakeChain implements ChainPort {
  program = TESTP; cluster = "devnet"; partner = "PARTNER";
  count = new Map<number, number>();
  vault = new Map<number, bigint>();
  txs = new Map<string, Tx>();
  height = 1000; n = 0; sends = 0;
  beforeSend?: () => void;
  dropSends = false;
  finality: "processed" | "confirmed" | "finalized" = "finalized";
  forceErr = false; lag = false;
  partnerUnits = BigInt(10) ** BigInt(15); partnerLamports = 10 ** 9;
  async balance() { return { units: this.partnerUnits, lamports: this.partnerLamports }; }
  lie: Partial<{ mint: string; campaign: string; program: string; kind: number; units: string; cluster: string }> = {};
  async campaign(id: number) { return { pda: "CAMP-" + id, mint: "TUSD" }; }
  async build(plan: Plan) {
    const sig = "sig" + ++this.n;
    const t: Tx = { plan, idx: this.count.get(plan.campaign) ?? 0, lastValid: this.height + 150 };
    this.txs.set(sig, t);
    return { sig, blockhash: "bh" + this.n, lastValid: t.lastValid, bytes: sig };
  }
  async send(bytes: string) {
    this.sends++;
    this.beforeSend?.();
    const t = this.txs.get(bytes)!;
    if (t.result || this.dropSends || this.height > t.lastValid) return;
    const c = t.plan.campaign;
    if (t.idx !== (this.count.get(c) ?? 0)) { t.result = "err"; return; } // the donation index was taken
    t.result = "ok";
    this.count.set(c, t.idx + 1);
    this.vault.set(c, (this.vault.get(c) ?? BigInt(0)) + BigInt(t.plan.units));
  }
  async seen(a: { sig: string }) {
    const t = this.txs.get(a.sig);
    return { status: t?.result ? { err: t.result === "err" || this.forceErr ? { custom: 1 } : null, confirmation: this.finality } : null, finalizedHeight: this.height, inHistory: !!t?.result };
  }
  async read(sig: string): Promise<GiftSeen | null> {
    const t = this.txs.get(sig)!;
    if (this.lag) return null;
    return { ok: t.result === "ok", cluster: this.lie.cluster ?? "devnet", programs: [this.lie.program ?? TESTP], signers: ["PARTNER"], memos: [t.plan.memo], donation: { pda: "DON-" + t.idx, campaign: this.lie.campaign ?? "CAMP-" + t.plan.campaign, donor: "PARTNER", amount: this.lie.units ?? t.plan.units, kind: this.lie.kind ?? t.plan.kind }, vaultMint: this.lie.mint ?? "TUSD" };
  }
  async pause() {}
  funded(c: number) { return this.vault.get(c) ?? BigInt(0); }
}

const NOW = 1_800_000_000;
const pay = (over: object = {}) => ({ id: "P1", key: "I1", state: "succeeded", fund: "zakat" as const, campaign: 3000000006, grossFils: 100_000, quote: synthQuote(100_000, 2_850, NOW), mode: "settlement_sim", ...over });

test("A1: the simulation cannot run in today's production configuration, and each condition is checked", () => {
  const base = { flag: "on", program: TESTP, liveProgram: LIVE, genesis: GENESIS.devnet, rpc: "https://devnet.helius-rpc.com", providerTest: true, partnerKey: true };
  assert.equal(simProblem(base), null);
  // production today: no flag, the live program, devnet, provider test, no partner key
  assert.match(simProblem({ program: LIVE, liveProgram: LIVE, genesis: GENESIS.devnet, rpc: "https://x", providerTest: true, partnerKey: false })!, /off here/);
  assert.match(simProblem({ ...base, program: LIVE })!, /live program/);
  assert.match(simProblem({ ...base, program: LIVE, liveFlag: "yes" })!, /live program/, "only the exact value on opens it");
  // the second switch opens the live program on devnet, and nothing else
  assert.equal(simProblem({ ...base, program: LIVE, liveFlag: "on" }), null);
  assert.match(simProblem({ ...base, program: LIVE, liveFlag: "on", genesis: GENESIS.mainnet })!, /mainnet/);
  assert.match(simProblem({ ...base, program: LIVE, liveFlag: "on", flag: undefined })!, /off here/);
  assert.match(simProblem({ ...base, program: LIVE, liveFlag: "on", providerTest: false })!, /test mode/);
  assert.match(simProblem({ ...base, program: LIVE, liveFlag: "on", partnerKey: false })!, /key/);
  assert.match(simProblem({ ...base, genesis: GENESIS.mainnet })!, /mainnet/);
  assert.match(simProblem({ ...base, genesis: GENESIS.testnet })!, /testnet/);
  assert.match(simProblem({ ...base, genesis: null })!, /could not be confirmed/);
  assert.match(simProblem({ ...base, genesis: "someLocalGenesis" })!, /could not be confirmed/, "an unknown genesis on a remote RPC is not localnet");
  assert.equal(simProblem({ ...base, genesis: "someLocalGenesis", rpc: "http://127.0.0.1:8899" }), null);
  assert.equal(clusterOf("x", "http://localhost:8899"), "localnet");
  assert.match(simProblem({ ...base, providerTest: false })!, /test mode/);
  assert.match(simProblem({ ...base, partnerKey: false })!, /key/);
  assert.match(simProblem({ ...base, flag: "yes" })!, /off here/);
});

test("A3: the synthetic quote: whole fils, whole token units, full amount to the vault, cost shown apart", () => {
  const q = synthQuote(100_000, 2_850, NOW);
  assert.equal(q.units, "272294077", "AED 1,000 at 3.6725 = $272.294077, rounded down to the unit");
  assert.equal(unitsOfFils(36_725).toString(), "100000000", "AED 367.25 = exactly $100");
  assert.equal(q.source, "synthetic, test");
  assert.equal(q.costBorneBy, "the sample charity (example)");
  assert.equal(q.providerCostFils, 2_850);
  assert.throws(() => synthQuote(100.5, 0, NOW));
  assert.equal(quoteProblem(q, 100_000, NOW + 10), null);
  assert.match(quoteProblem(q, 100_000, q.expiresAt)!, /expired/);
  assert.match(quoteProblem(null, 100_000, NOW)!, /no conversion quote/);
  assert.match(quoteProblem({ ...q, units: "1" }, 100_000, NOW)!, /does not match/);
  assert.match(quoteProblem(q, 100_001, NOW)!, /does not match/);
});

test("A2: a second charge only after the first attempt is checked; two real charges keep both, fund once", () => {
  assert.equal(retryProblem(null), null);
  assert.equal(retryProblem("failed"), null);
  assert.equal(retryProblem("cancelled"), null);
  assert.match(retryProblem("pending")!, /still open or unclear/);
  assert.match(retryProblem("unknown")!, /still open or unclear/);
  assert.match(retryProblem("succeeded")!, /already paid/);
  const i: Intent = { id: "I1", institution: "x", campaign: 1, environment: { program: TESTP, cluster: "devnet" }, fund: "zakat", amountFils: 100_000, currency: "AED", quoteId: "q", quoteVersion: 1, mode: "settlement_sim", attempts: ["P1", "P2"], createdAt: NOW };
  const a = markPaid(i, "P1");
  assert.equal(a.duplicate, false);
  assert.equal(markPaid(a.intent, "P1").duplicate, false, "the same success again is not a duplicate");
  const b = markPaid(a.intent, "P2");
  assert.equal(b.duplicate, true);
  assert.deepEqual(b.intent.duplicates, ["P2"]);
  assert.equal(b.intent.paidBy, "P1", "the first success stays the one that funds it");
  assert.throws(() => markPaid(i, "P9"));
});

test("webhook three times (and the browser never came back): one settlement, one funding", async () => {
  const st = memStore(), ch = new FakeChain(), e = settler(st, ch, () => NOW);
  for (let i = 0; i < 3; i++) await e.onPayment(pay());
  const s = await st.get("I1");
  assert.equal(s!.state, "verified");
  assert.equal(ch.funded(3000000006), BigInt(272294077));
  assert.equal(ch.count.get(3000000006), 1);
  assert.equal(s!.attempts.length, 1);
});

test("two workers at once: one settlement record, one gift, at most one funding", async () => {
  const st = memStore(), ch = new FakeChain(), e1 = settler(st, ch, () => NOW), e2 = settler(st, ch, () => NOW);
  await Promise.all([e1.onPayment(pay()), e2.onPayment(pay()), e1.onPayment(pay())]);
  await e2.onPayment(pay());
  assert.equal(ch.funded(3000000006), BigInt(272294077));
  assert.equal(ch.count.get(3000000006), 1);
  assert.equal(st.m.size, 1);
  assert.equal((await st.get("I1"))!.state, "verified");
});

test("process stopped right after the chain submit: the restart finds the signature and never funds twice", async () => {
  let t = NOW;
  const st = memStore(), ch = new FakeChain();
  st.failOn = (s) => s.state === "submitted"; // stops after send, before "submitted" is saved
  await assert.rejects(settler(st, ch, () => t).onPayment(pay()), /process stopped/);
  assert.equal(ch.funded(3000000006), BigInt(272294077), "the transaction landed");
  assert.equal((await st.get("I1"))!.state, "signed");
  st.failOn = undefined; st.dead = false; // restarted
  // the lease is still held: a worker within its time does nothing
  assert.equal((await settler(st, ch, () => t).onPayment(pay()))!.state, "signed");
  t += 120; // the lease has run out
  const s = await settler(st, ch, () => t).onPayment(pay());
  assert.equal(s!.state, "verified");
  assert.equal(s!.attempts.length, 1, "the same transaction, found on chain");
  assert.equal(ch.funded(3000000006), BigInt(272294077));
});

test("another gift takes the donation index first: the failed transaction is proven failed, then rebuilt once", async () => {
  const st = memStore(), ch = new FakeChain();
  let first = true;
  ch.beforeSend = () => { if (first) { first = false; ch.count.set(3000000006, 1); } };
  const s = await settler(st, ch, () => NOW).onPayment(pay());
  assert.equal(s!.state, "verified");
  assert.deepEqual(s!.attempts.map((a) => a.outcome), ["failed", "landed"]);
  assert.equal(ch.funded(3000000006), BigInt(272294077));
});

test("a transaction that never lands: resent with the same bytes while valid, rebuilt only after it expired", async () => {
  const st = memStore(), ch = new FakeChain();
  ch.dropSends = true;
  const e = settler(st, ch, () => NOW);
  let s = await e.onPayment(pay());
  assert.equal(s!.state, "submitted");
  assert.equal(s!.attempts.length, 1);
  const sends = ch.sends;
  s = await e.onPayment(pay());
  assert.equal(s!.attempts.length, 1, "still valid: no new transaction");
  assert.ok(ch.sends > sends, "the same bytes were sent again");
  ch.height += 200; // finalized past its limit, never in the history
  ch.dropSends = false;
  s = await e.onPayment(pay());
  assert.equal(s!.state, "verified");
  assert.deepEqual(s!.attempts.map((a) => a.outcome), ["expired", "landed"]);
  assert.equal(ch.funded(3000000006), BigInt(272294077));
});

for (const [name, lie, re] of [
  ["wrong mint", { mint: "OTHER" }, /another token/],
  ["wrong campaign", { campaign: "CAMP-9" }, /another campaign/],
  ["wrong program", { program: LIVE }, /program was not called/],
  ["wrong kind", { kind: 0 }, /kind is gift, not zakat/],
  ["wrong amount", { units: "272294076" }, /272294076 units/],
  ["wrong cluster", { cluster: "mainnet" }, /cluster/],
] as const) {
  test(`A6: ${name} goes to review, never to success`, async () => {
    const st = memStore(), ch = new FakeChain();
    ch.lie = lie;
    const s = await settler(st, ch, () => NOW).onPayment(pay());
    assert.equal(s!.state, "needs_review");
    assert.match(s!.review!, re);
    assert.equal(s!.verified, undefined);
  });
}

test("AED only never changes a vault, whatever the payment does", async () => {
  const st = memStore(), ch = new FakeChain(), e = settler(st, ch, () => NOW);
  for (const state of ["succeeded", "refunded_partial", "chargeback"]) assert.equal(await e.onPayment(pay({ mode: "aed_only", state })), null);
  assert.equal(await e.onPayment(pay({ mode: undefined })), null, "records made before the modes are AED only");
  assert.equal(ch.funded(3000000006), BigInt(0));
  assert.equal(ch.sends, 0);
  assert.equal(st.m.size, 0);
});

test("an expired or missing quote stops the step: nothing is planned or sent", async () => {
  const st = memStore(), ch = new FakeChain();
  assert.equal(await settler(st, ch, () => NOW + 31 * 60).onPayment(pay()), null);
  assert.equal(await settler(st, ch, () => NOW).onPayment(pay({ quote: null })), null);
  assert.equal(ch.sends, 0);
  assert.equal(st.m.size, 0);
});

test("a payment that is not completed is never funded", async () => {
  const st = memStore(), ch = new FakeChain(), e = settler(st, ch, () => NOW);
  for (const state of ["pending", "unknown", "failed", "needs_review"]) assert.equal(await e.onPayment(pay({ state })), null);
  assert.equal(ch.sends, 0);
});

test("A9: a refund or chargeback after settlement keeps the gift, is recorded once and goes to review", async () => {
  const st = memStore(), ch = new FakeChain(), e = settler(st, ch, () => NOW);
  await e.onPayment(pay());
  await e.onPayment(pay({ state: "refunded_partial", refundedFils: 20_000 }));
  await e.onPayment(pay({ state: "refunded_partial", refundedFils: 20_000 }));
  let s = await e.onPayment(pay({ state: "chargeback" }));
  assert.equal(s!.state, "verified", "the chain is not reversed");
  assert.equal(s!.bank!.length, 2);
  assert.match(s!.review!, /chargeback .*stays; a person reviews it/);
  assert.equal(ch.funded(3000000006), BigInt(272294077));
  // a refund before any funding: nothing is funded afterwards
  const st2 = memStore(), ch2 = new FakeChain();
  s = await settler(st2, ch2, () => NOW).onPayment(pay({ state: "refunded" }));
  assert.equal(s, null);
  assert.equal(ch2.sends, 0);
  assert.equal(withBankEvent({ ...(await st.get("I1"))!, state: "planned", bank: [] }, { kind: "refunded", fils: 100_000, at: NOW }).review, (await st.get("I1"))!.review, "before funding it is noted, not put to review as a reversal");
});

test("A7 + A10: the public side carries no identity or payment key; the partner's gift is not the guest's payment", async () => {
  const st = memStore(), ch = new FakeChain();
  const s = await settler(st, ch, () => NOW).onPayment(pay());
  const pub = JSON.stringify(publicGift(s!));
  for (const secret of ["P1", "I1", s!.id]) assert.ok(!pub.includes(secret), secret);
  assert.match(pub, /WhiteDon settlement partner \(test\)/);
  assert.ok(!/simulat/i.test(JSON.parse(pub).partner), "no 'simulation' wording on screen");
  assert.equal(s!.partner, "PARTNER", "the donor on chain is the partner, never the guest");
});

test("A8: separate events with source and who is responsible; campaign steps are campaign-level evidence", async () => {
  const st = memStore(), ch = new FakeChain();
  const s = await settler(st, ch, () => NOW).onPayment(pay());
  const p = { state: "succeeded", paidAt: NOW, provider: "simulated", terms: { recipient: "Sample charity", title: "Scholarships", mode: "settlement_sim" as const } };
  const t = timeline(p, s, { invoiceApproved: { at: NOW + 5, ref: "inv" }, supplierPaid: null, delivered: null });
  assert.deepEqual(t.map((x) => x.key), ["collected", "settled", "allocated", "vault", "invoice", "supplier", "delivered"]);
  assert.equal(t.find((x) => x.key === "vault")!.state, "done");
  assert.equal(t.find((x) => x.key === "vault")!.simulation, true);
  for (const k of ["invoice", "supplier", "delivered"]) assert.equal(t.find((x) => x.key === k)!.level, "campaign-level evidence");
  assert.equal(t.find((x) => x.key === "supplier")!.state, "pending");
  assert.ok(t.every((x) => x.source && x.responsible));
  assert.equal(timeline({ ...p, state: "chargeback" }, s, {})[0].state, "disputed");
  assert.equal(timeline({ ...p, state: "refunded" }, s, {})[0].state, "refunded");
  assert.equal(timeline({ ...p, terms: { ...p.terms, mode: "aed_only" } }, null, {}).find((x) => x.key === "vault")!.source, "not in this mode: AED only");
});

test("giftProblems lists nothing for a matching gift", () => {
  const x = { program: TESTP, cluster: "devnet", mint: "M", campaignPda: "C", kind: 1 as const, units: "5", signer: "S", memo: "m" };
  assert.deepEqual(giftProblems(x, { ok: true, cluster: "devnet", programs: [TESTP], signers: ["S"], memos: ["m"], donation: { pda: "D", campaign: "C", donor: "S", amount: "5", kind: 1 }, vaultMint: "M" }), []);
});

test("A10: the partner's vault gift is never a second payment in the guest's statement or practice period", async () => {
  const { statementRows, statementTotals, guestRows } = await import("../lib/statement.ts");
  const W = "4X2L97kVPYt2kdfrMhZEjQFkFwCFsNiASZfAyom3BvYA", PARTNER = "PARTNERxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx";
  // the chain holds the partner's zakat gift to the campaign (the simulation) and nothing from the guest
  const chainGifts = [{ pda: "D9", campaign: 3000000006, donor: PARTNER, amount: 272.294077, index: 16, time: NOW, kind: "zakat" as const, kindId: 1 }];
  const match = { payment: "P1", wallet: W, track: "demo", period: "QV", aedFils: 100_000, usdCents: 27229, peg: 3.6725, at: NOW, campaign: 3000000006, message: "m", signature: "s", corrections: [] };
  const rows = [...statementRows([], chainGifts, W, [], true, {}, "demo"), ...guestRows([match])];
  assert.equal(rows.length, 1, "one row: the guest payment itself");
  const t = statementTotals(rows);
  assert.equal(t.verified + t.demo + t.declared + t.review, 272.29, "counted once, at the guest payment's amount");
  assert.equal(statementRows([], chainGifts, W, [], true, {}).length, 0, "the partner's gift is not the guest's on the personal statement either");
});

// ---------------------------------------------------------------- review fixes (finality, lag, balance)
test("fix 1: an error seen before finality is not proof; success counts from confirmed, verified only when finalized", async () => {
  const { nextForTx } = await import("../lib/settlement/model.ts");
  const a = { sig: "s", blockhash: "b", lastValid: 100, bytes: "s", at: 0 };
  assert.equal(nextForTx(a, { status: { err: { x: 1 }, confirmation: "processed" }, finalizedHeight: 50, inHistory: true }), "wait");
  assert.equal(nextForTx(a, { status: { err: { x: 1 }, confirmation: "confirmed" }, finalizedHeight: 50, inHistory: true }), "wait");
  assert.equal(nextForTx(a, { status: { err: { x: 1 }, confirmation: "finalized" }, finalizedHeight: 50, inHistory: true }), "rebuild-failed");
  assert.equal(nextForTx(a, { status: { err: null, confirmation: "processed" }, finalizedHeight: 50, inHistory: true }), "wait");
  assert.equal(nextForTx(a, { status: { err: null, confirmation: "confirmed" }, finalizedHeight: 50, inHistory: true }), "confirmed");
  // the engine: landed at "confirmed" stays confirmed until the chain finalizes it
  const st = memStore(), ch = new FakeChain();
  ch.finality = "confirmed";
  const e = settler(st, ch, () => NOW);
  let s = await e.onPayment(pay());
  assert.equal(s!.state, "confirmed");
  ch.finality = "finalized";
  s = await e.onPayment(pay());
  assert.equal(s!.state, "verified");
  assert.equal(ch.funded(3000000006), BigInt(272294077));
});

test("fix 1: a failure seen only before finality never builds a second transaction", async () => {
  const st = memStore(), ch = new FakeChain();
  ch.finality = "processed";
  ch.forceErr = true; // the RPC shows an error on a fork that will be dropped
  const e = settler(st, ch, () => NOW);
  const s = await e.onPayment(pay());
  assert.equal(s!.attempts.length, 1);
  assert.ok(!["needs_review", "planned"].includes(s!.state));
});

test("fix 2: a lagging or failed RPC read waits and looks again; only a real mismatch is review", async () => {
  const st = memStore(), ch = new FakeChain();
  ch.lag = true;
  const e = settler(st, ch, () => NOW);
  let s = await e.onPayment(pay());
  assert.equal(s!.state, "confirmed", "not visible yet: wait");
  ch.lag = false;
  s = await e.onPayment(pay());
  assert.equal(s!.state, "verified");
});

test("fix 4: a partner low on test tokens or SOL is blocked with a plain reason and uses up no attempt", async () => {
  const st = memStore(), ch = new FakeChain();
  ch.partnerUnits = BigInt(1000);
  const e = settler(st, ch, () => NOW);
  let s = await e.onPayment(pay());
  assert.equal(s!.state, "planned");
  assert.match(s!.blocked!, /settlement partner's test wallet has \$0\.001000 .* needs \$272\.294077/);
  assert.equal(s!.attempts.length, 0);
  ch.partnerUnits = BigInt(10) ** BigInt(12);
  ch.partnerLamports = 1000;
  s = await e.onPayment(pay());
  assert.match(s!.blocked!, /SOL/);
  ch.partnerLamports = 10 ** 9;
  s = await e.onPayment(pay());
  assert.equal(s!.state, "verified");
  assert.equal(s!.blocked, undefined);
});

test("fix 3: two retries at once open one new attempt; the other is told it is already being tried", async () => {
  const { appendAttempt } = await import("../lib/settlement/model.ts");
  const i: Intent = { id: "I1", institution: "x", campaign: 1, environment: { program: TESTP, cluster: "devnet" }, fund: "zakat", amountFils: 100_000, currency: "AED", quoteId: "q", quoteVersion: 1, mode: "aed_only", attempts: ["P1"], createdAt: NOW };
  const a = appendAttempt(i, "P1", "P2");
  assert.deepEqual(a.attempts, ["P1", "P2"]);
  assert.throws(() => appendAttempt(a, "P1", "P3"), /already being tried again/);
  assert.throws(() => appendAttempt({ ...i, paidBy: "P1" }, "P1", "P3"), /already paid/);
});

test("fix 3: an attempt whose order may exist at the provider stays unclear; it frees a retry only when no payment page ever reached the person and its window passed", async () => {
  const { openingState } = await import("../lib/settlement/model.ts");
  assert.equal(openingState({ openedAt: NOW, payUrlGiven: false, providerOrder: undefined }, NOW + 60), "unknown");
  assert.equal(openingState({ openedAt: NOW, payUrlGiven: false, providerOrder: undefined }, NOW + 3601), "cancelled");
  assert.equal(openingState({ openedAt: NOW, payUrlGiven: true, providerOrder: undefined }, NOW + 99999), "unknown", "a page was shown: it stays unclear until the provider answers");
  assert.equal(openingState({ openedAt: NOW, payUrlGiven: true, providerOrder: "ord" }, NOW), null, "a known order is asked of the provider as usual");
});
