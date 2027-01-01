// R02: a zakat payment made on /zakat/pay is tied to a person and a period only when the giver says so.
// Pure rules (lib/zakatLink) and the statement rows that show them apart.
import { test } from "node:test";
import assert from "node:assert/strict";
import { campaignProblem, claimOnce, confirmKey, correctionsFor, guestNet, LINK_DRAFT_VERSION, matchProblem, overpayProblem, payOutcome, periodGate, readLinkDraft, reviewFor, usdCentsOfFils, type GuestMatch } from "../lib/zakatLink.ts";
import { lockEstimate, periodSums } from "../lib/zakatMatch.ts";
import { statementRows, statementTotals } from "../lib/statement.ts";
import { queued } from "../lib/keyQueue.ts";
import type { PaymentRecord } from "../lib/payments/model.ts";
import type { DonationView } from "../lib/chain.ts";
import type { Hawl, ZakatReceipt, ZakatState } from "../lib/hawl.ts";

const W = "4X2L97kVPYt2kdfrMhZEjQFkFwCFsNiASZfAyom3BvYA";
const W2 = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
const t0 = Date.UTC(2027, 0, 10) / 1000;
const hawl = (o: Partial<Hawl> = {}): Hawl => ({ madhhab: "hanafi", startedAt: t0 - 400 * 86400, startTx: "p1", balance: 20000, nisab: 6000, checks: [], estimate: 500, ...o });
const rcp = (tx: string, amount: number, o: Partial<ZakatReceipt> = {}): ZakatReceipt => ({ year: 1, zakat: amount, sadaqah: 0, splits: [{ campaign: 3, amount, kind: "zakat", donation: "D" + tx }], madhhab: "hanafi", tx, at: t0, niyyah: true, period: "p1", ...o });
const state = (receipts: ZakatReceipt[], h: Hawl | null = hawl()): ZakatState => ({ hawl: h, receipts });
const view = (s: ZakatState, complete = true) => ({ hawl: s.hawl, complete, period: periodSums(s) });

test("500 due: 200 counted toward the period leaves 300; the review shows now and after from the server's numbers", () => {
  const s = state([rcp("a", 200)]);
  assert.equal(periodSums(s).remaining, 300);
  assert.deepEqual(reviewFor(30000, 10000), { nowCents: 30000, afterCents: 20000, overCents: 0 });
  assert.deepEqual(reviewFor(30000, 45000), { nowCents: 30000, afterCents: 0, overCents: 15000 });
});

test("a separate payment of 200 leaves the period at 500", () => {
  const s = state([rcp("once1", 200, { period: undefined, once: true })]);
  assert.equal(periodSums(s).remaining, 500);
});

test("100 then 400 close 500 exactly, against the fixed estimate (never recomputed from today's balance)", () => {
  const s = state([rcp("a", 100), rcp("b", 400)]);
  assert.equal(periodSums(s).remaining, 0);
  // a later payment of the same period uses the fixed 500, whatever the balance is now
  assert.equal(lockEstimate(500, 0, 0), 500);
  assert.throws(() => lockEstimate(500, 480, 20000), /fixed/);
});

test("a payment for a parent leaves the child's balance alone, and shows under the parent, not under Me", () => {
  const parent = state([rcp("par", 200, { onBehalf: true })]);
  const child = state([]);
  assert.equal(periodSums(parent).remaining, 300);
  assert.equal(periodSums(child).remaining, 500);
  // the parent's separate ("one-time") payment for them: a row under the parent, labelled
  const once = rcp("once2", 150, { period: undefined, once: true, onBehalf: true });
  const parentRows = statementRows([once], [], W, [], false, {});
  assert.equal(parentRows.length, 1);
  assert.equal(parentRows[0].link, "separate-other");
  assert.equal(parentRows[0].status, "verified");
  // Me's statement: the same donation is someone else's, never Me's
  const gift: DonationView = { pda: "Donce2", campaign: 3, donor: W, amount: 150, index: 0, time: t0, kind: "zakat", kindId: 1 };
  const meRows = statementRows([], [gift], W, [once], true, {});
  assert.equal(meRows.length, 0);
});

test("statement labels: counted toward a period, separate, and unmarked older page gifts exactly as before", () => {
  const rows = statementRows([rcp("a", 200)], [{ pda: "Dpage", campaign: 3, donor: W, amount: 50, index: 0, time: t0, kind: "zakat", kindId: 1 }], W, [], true, { Dpage: "page" });
  const byDon = Object.fromEntries(rows.map((r) => [r.donation, r]));
  assert.equal(byDon["Da"].link, "period");
  assert.equal(byDon["Dpage"].link, "separate");
  assert.equal(byDon["Dpage"].status, "verified");
  assert.equal(statementTotals(rows).verified, 250);
});

test("a payment recorded as needs review is shown but counted nowhere", () => {
  const r = rcp("late", 120, { period: undefined, review: "The period changed before this payment was saved.", reviewPeriod: "p0" });
  const s = state([r]);
  assert.equal(periodSums(s).remaining, 500);
  const rows = statementRows([r], [], W, [], false, {});
  assert.equal(rows[0].status, "review");
  assert.equal(statementTotals(rows).verified, 0);
});

test("period gate: no period, not due yet, no fixed estimate: each says why; a complete period with an estimate passes", () => {
  assert.match(periodGate(null).reason!, /no zakat period/i);
  assert.match(periodGate(view(state([], null))).reason!, /no zakat period/i);
  assert.match(periodGate(view(state([]), false)).reason!, /not due yet/i);
  assert.match(periodGate(view(state([], hawl({ estimate: undefined })))).reason!, /no fixed estimate/i);
  assert.equal(periodGate(view(state([]))).ok, true);
  const paid = view(state([rcp("a", 500)]));
  assert.match(periodGate(paid).reason!, /nothing is left/i);
});

test("above what is left: refused unless the giver confirmed it", () => {
  assert.equal(overpayProblem(30000, 30000, false), null);
  assert.match(overpayProblem(30000, 30001, false)!, /more than what is left/);
  assert.equal(overpayProblem(30000, 30001, true), null);
});

test("draft: keeps choice, person and period; old drafts load without them; another wallet drops them and says so", () => {
  const now = 1_000_000;
  const d = { v: LINK_DRAFT_VERSION, slug: "earthquake-relief", amount: "200", at: now - 10, choice: "other", person: "p-1", target: "period", period: "p1", wallet: W, program: "Prog" };
  const same = readLinkDraft(JSON.stringify(d), now, { wallet: W, program: "Prog" });
  assert.equal(same.draft?.choice, "other");
  assert.equal(same.draft?.period, "p1");
  assert.equal(same.notice, "");
  // the old format (slug, amount, at) still loads, with no choice made
  const old = readLinkDraft(JSON.stringify({ slug: "earthquake-relief", amount: "20", at: now - 10 }), now, { wallet: W, program: "Prog" });
  assert.equal(old.draft?.slug, "earthquake-relief");
  assert.equal(old.draft?.choice, undefined);
  // another wallet: the person/period choice is dropped, with a notice
  const other = readLinkDraft(JSON.stringify(d), now, { wallet: W2, program: "Prog" });
  assert.equal(other.draft?.choice, undefined);
  assert.equal(other.draft?.person, undefined);
  assert.equal(other.draft?.period, undefined);
  assert.equal(other.draft?.slug, "earthquake-relief");
  assert.match(other.notice, /another wallet/);
  // another program (environment) drops the same, expired and broken drafts are null, never a crash
  assert.equal(readLinkDraft(JSON.stringify(d), now, { wallet: W, program: "Other" }).draft?.period, undefined);
  assert.equal(readLinkDraft(JSON.stringify({ ...d, at: now - 31 * 60 * 1000 }), now, { wallet: W, program: "Prog" }).draft, null);
  for (const raw of ["{", "null", "[]", JSON.stringify({ ...d, choice: "steal" }), JSON.stringify({ ...d, person: { x: 1 } })]) {
    const r = readLinkDraft(raw, now, { wallet: W, program: "Prog" });
    assert.ok(r.draft === null || r.draft.choice === undefined || ["period", "separate", "other"].includes(r.draft.choice));
  }
});

test("the confirmation is tied to wallet, person, period, program, campaign, amount and choice: any change asks again", () => {
  const base = { wallet: W, choice: "period", person: "me", period: "p1", program: "Prog", slug: "earthquake-relief", cents: 20000 };
  const k = confirmKey(base);
  for (const change of [{ wallet: W2 }, { person: "p-2" }, { period: "p2" }, { program: "X" }, { slug: "engineering-scholarships" }, { cents: 20001 }, { choice: "separate" }])
    assert.notEqual(confirmKey({ ...base, ...change }), k, JSON.stringify(change));
  assert.equal(confirmKey({ ...base }), k);
});

test("campaign closed or need filled between the review and the payment: refused at the last check", () => {
  const ok = { exists: true, closed: false, verified: true, zakatCategory: true, approved: true, remainingCents: 50000 };
  assert.equal(campaignProblem(ok, 20000), null);
  assert.match(campaignProblem({ ...ok, closed: true }, 20000)!, /closed/i);
  assert.match(campaignProblem({ ...ok, remainingCents: 10000 }, 20000)!, /remaining need/i);
  assert.match(campaignProblem({ ...ok, zakatCategory: false }, 20000)!, /zakat/i);
  assert.match(campaignProblem({ ...ok, approved: false }, 20000)!, /eligibility/i);
  assert.match(campaignProblem({ ...ok, exists: false }, 20000)!, /unavailable/i);
});

test("a payment already on chain is never dropped: a changed period records it as needs review", () => {
  const s = state([], hawl({ startTx: "p2" }));
  assert.deepEqual(payOutcome(s, { period: "p1" }, true), { review: "The period changed before this payment was saved: it is kept for review and not counted." });
  assert.deepEqual(payOutcome(state([]), { period: "p1" }, true), {});
  assert.match(payOutcome(state([]), { period: "p1" }, false).review!, /not complete/);
  assert.match(payOutcome(state([], null), { period: "p1" }, true).review!, /no longer/);
});

// ---------------- guest AED test payments ----------------
const terms = { campaign: 3000000006, slug: "engineering-scholarships", title: "Scholarships", recipient: "Tolvarin Builders Fund", purpose: "zakat" as const, amountFils: 73450, currency: "AED" as const, feeFils: 0, feeNote: "" };
const pay = (o: Partial<PaymentRecord> = {}): PaymentRecord => ({ id: "P".repeat(24), provider: "simulated", providerOrder: "SIM-1", terms, state: "succeeded", refundedFils: 0, events: [], createdAt: 1, updatedAt: 1, ownerHash: "h", ...o });

test("AED to dollars at the fixed peg, in whole cents", () => {
  assert.equal(usdCentsOfFils(73450), 20000); // AED 734.50 = $200.00 at 3.6725
  assert.equal(usdCentsOfFils(367), 100 - 0); // rounded to the cent
});

test("a test payment counts only toward the practice period: a personal period is refused", () => {
  const ok = { payment: pay(), owner: true, session: W, wallet: W, track: "demo", periodOk: true };
  assert.equal(matchProblem(ok), null);
  assert.match(matchProblem({ ...ok, track: "me" })!, /test money.*practice/i);
  assert.match(matchProblem({ ...ok, track: "a".repeat(64) })!, /test money.*practice/i);
  assert.match(matchProblem({ ...ok, owner: false })!, /browser that made/);
  assert.match(matchProblem({ ...ok, session: W2 })!, /sign in/i);
  assert.match(matchProblem({ ...ok, payment: pay({ terms: { ...terms, purpose: "sadaqah" } }) })!, /zakat/);
  for (const st of ["pending", "failed", "refunded", "chargeback", "needs_review"] as const) assert.match(matchProblem({ ...ok, payment: pay({ state: st }) })!, /completed/, st);
  assert.match(matchProblem({ ...ok, periodOk: false })!, /period/);
});

const match = (o: Partial<GuestMatch> = {}): GuestMatch => ({ payment: "P".repeat(24), wallet: W, track: "demo", period: "p1", aedFils: 73450, usdCents: 20000, peg: 3.6725, at: t0, message: "m", signature: "s", corrections: [], ...o });

test("partial refund, full refund and chargeback each add one correction, once; nothing is overwritten", () => {
  const m = match();
  assert.deepEqual(correctionsFor(m, pay()), []);
  const part = correctionsFor(m, pay({ state: "refunded_partial", refundedFils: 36725 }));
  assert.equal(part.length, 1);
  assert.equal(part[0].usdCents, 10000);
  const m2 = { ...m, corrections: part };
  assert.deepEqual(correctionsFor(m2, pay({ state: "refunded_partial", refundedFils: 36725 })), [], "the same event twice adds nothing");
  const full = correctionsFor(m2, pay({ state: "refunded", refundedFils: 73450 }));
  assert.equal(full.length, 1);
  assert.equal(full[0].usdCents, 10000, "only the part not yet restored");
  const m3 = { ...m2, corrections: [...part, ...full] };
  assert.equal(guestNet([m3]).netCents, 0);
  // a chargeback restores what is still counted, once
  const cb = correctionsFor(m, pay({ state: "chargeback" }));
  assert.equal(cb.length, 1);
  assert.equal(cb[0].usdCents, 20000);
  assert.deepEqual(correctionsFor({ ...m, corrections: cb }, pay({ state: "chargeback" })), []);
  assert.equal(guestNet([m]).netCents, 20000);
});

test("one payment matches once: two concurrent requests give one match; another period, person or wallet is refused", async () => {
  const kv = new Map<string, GuestMatch>();
  const lockFn = <T,>(k: string, f: () => Promise<T>) => queued(k, f);
  const io = { get: async (k: string) => kv.get(k) ?? null, set: async (k: string, v: GuestMatch) => { await new Promise((r) => setTimeout(r, 5)); kv.set(k, v); }, lock: lockFn };
  const [a, b] = await Promise.allSettled([claimOnce(io, "k", match()), claimOnce(io, "k", match({ at: t0 + 1 }))]);
  assert.equal(a.status, "fulfilled");
  assert.equal(b.status, "fulfilled", "the same match again is the same match");
  assert.equal(kv.size, 1);
  assert.equal(kv.get("k")!.at, t0);
  const [c, d] = await Promise.allSettled([claimOnce(io, "k2", match({ period: "p1" })), claimOnce(io, "k2", match({ period: "p2" }))]);
  assert.deepEqual([c.status, d.status], ["fulfilled", "rejected"]);
  await assert.rejects(claimOnce(io, "k", match({ period: "p9" })), /already counted/);
  await assert.rejects(claimOnce(io, "k", match({ wallet: W2 })), /already counted/);
  await assert.rejects(claimOnce(io, "k", match({ track: "b".repeat(64) })), /already counted/);
});

test("practice statement: a matched guest payment and its correction are rows of their own", async () => {
  const { guestRows } = await import("../lib/statement.ts");
  const m = match({ campaign: 3000000006, corrections: [{ id: "refund:36725", kind: "refund_partial", usdCents: 10000, aedFils: 36725, at: t0 + 5 }] });
  const rows = guestRows([m]);
  assert.equal(rows[0].campaign, 3000000006);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((r) => [r.link, r.amount]), [["period", 200], ["correction", -100]]);
  assert.equal(statementTotals(rows).verified, 100);
});

test("zakat records of a preview on a test program never share keys with the live program", async () => {
  const { programScope } = await import("../lib/programScope.ts");
  const live = "Gu1yUXDiByD1bJc32mCkzHESejatt8qFYgDcfuU3RGdu";
  assert.equal(programScope(undefined, live), "");
  assert.equal(programScope(live, live), "");
  assert.equal(programScope("4Tdr913yzFNB2XS9vbdLEVqGttYYgNwQHhbePNqhPxDX", live), "prog-4Tdr913y:");
});

test("a receipt saved a day later is kept: on-chain records are timed by their block, not by now", async () => {
  const { recordTimeProblem } = await import("../lib/zakatLink.ts");
  const at = 1_800_000_000, day = 86400;
  for (const k of ["pay", "once", "declare", "fix"]) {
    assert.equal(recordTimeProblem(k, at, at + 20, at + day), null, k);
    assert.match(recordTimeProblem(k, at, at + 2000, at + day)!, /too old/, k + ": signed long after it was prepared");
    assert.match(recordTimeProblem(k, at, null, at + 10)!, /not known/);
  }
  assert.match(recordTimeProblem("start", at, at + 20, at + day)!, /too old/, "the now check stays for other records");
  assert.equal(recordTimeProblem("start", at, at + 20, at + 100), null);
});

test("a waiting payment frees the page only when it failed or can no longer land", async () => {
  const { pendingState } = await import("../lib/zakatLink.ts");
  assert.equal(pendingState({ err: null }, 100, 150), "landed");
  assert.equal(pendingState({ err: { InstructionError: [0, "x"] } }, 100, 150), "failed");
  assert.equal(pendingState(null, 151, 150), "expired");
  assert.equal(pendingState(null, 150, 150), "unknown");
  assert.equal(pendingState(null, null, 150), "unknown");
  assert.equal(pendingState(null, 999, undefined), "unknown", "without its blockhash limit it is never taken as expired");
});
