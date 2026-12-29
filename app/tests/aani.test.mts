// Aani (simulated): same record, verification and idempotency as card; only the method differs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { AANI_EXPIRY_SECS, AANI_MAX_FILS, applyOrder, amounts, mapState, methodOf, methodProblem, simNext, simState, steps, type PaymentRecord, type ProviderOrder, type Terms } from "../lib/payments/model.ts";
import { cardButtonVisible, paymentsOn } from "../lib/payments/prefill.ts";

const terms: Terms = { campaign: 3000000006, slug: "engineering-scholarships", title: "Scholarships", recipient: "Tolvarin Builders Fund", purpose: "zakat", method: "aani", amountFils: 100000, currency: "AED", feeFils: 0, feeNote: "Aani fee not known yet" };
const rec = (): PaymentRecord => ({ id: "A".repeat(24), provider: "simulated", providerOrder: "SIM-aaaaaaaaaaaa", outlet: "simulated-outlet", terms, state: "pending", refundedFils: 0, events: [], createdAt: 1, updatedAt: 1 });
const T0 = 1_800_000_000;
const sim = (state = "STARTED") => ({ state, method: "aani" as const, expiresAt: T0 + AANI_EXPIRY_SECS });
const order = (state: string): ProviderOrder => ({ outlet: "simulated-outlet", reference: "SIM-aaaaaaaaaaaa", action: "PURCHASE", amountFils: 100000, currency: "AED", state, refundedFils: 0 });
let n = 0;
const no = () => "TEST-A" + ++n;

test("approve: one record, one receipt, steps follow; no fee is claimed", () => {
  const s = simNext(sim(), "approve", T0 + 10);
  assert.equal(s, "PURCHASED");
  const r = applyOrder(rec(), order(s), "return", T0 + 10, no);
  assert.equal(r.state, "succeeded");
  assert.ok(r.receiptNo);
  assert.equal(amounts(r).fee, 0);
  assert.equal(amounts(r).net, 100000);
  assert.ok(steps(r)[0].done);
});

test("decline: failed, no receipt", () => {
  const r = applyOrder(rec(), order(simNext(sim(), "decline", T0 + 10)), "return", T0 + 10, no);
  assert.equal(r.state, "failed");
  assert.equal(r.receiptNo, undefined);
});

test("no answer: the request expires on its own and can no longer be approved", () => {
  assert.equal(simState(sim(), T0 + AANI_EXPIRY_SECS - 1), "STARTED");
  assert.equal(simState(sim(), T0 + AANI_EXPIRY_SECS), "EXPIRED");
  assert.equal(mapState(order("EXPIRED")), "cancelled");
  assert.throws(() => simNext(sim(), "approve", T0 + AANI_EXPIRY_SECS + 5), /expired/);
  assert.equal(simNext(sim(), "expire", T0 + 10), "EXPIRED");
  const r = applyOrder(rec(), order("EXPIRED"), "poll", T0 + AANI_EXPIRY_SECS, no);
  assert.equal(r.state, "cancelled");
  assert.equal(r.receiptNo, undefined);
});

test("late approval (after the waiting screen gave up, before expiry): pending, then one record", () => {
  let r = applyOrder(rec(), order(simState(sim(), T0 + 200)), "poll", T0 + 200, no);
  assert.equal(r.state, "pending", "still waiting: nothing taken, nothing new opened");
  const s = simNext(sim(), "approve", T0 + 250);
  r = applyOrder(r, order(s), "webhook", T0 + 250, no);
  r = applyOrder(r, order(s), "poll", T0 + 251, no);
  assert.equal(r.state, "succeeded");
  assert.equal(r.events.filter((e) => e.state === "succeeded").length, 1);
});

test("a repeated answer changes nothing: the first one stands", () => {
  const paid = sim("PURCHASED");
  assert.equal(simNext(paid, "decline", T0 + 20), "PURCHASED");
  assert.equal(simNext(paid, "approve", T0 + 20), "PURCHASED");
  let r = applyOrder(rec(), order("PURCHASED"), "return", T0 + 20, no);
  const first = r.receiptNo;
  for (let i = 0; i < 3; i++) r = applyOrder(r, order("PURCHASED"), "webhook", T0 + 30 + i, no);
  assert.equal(r.receiptNo, first);
  assert.equal(r.events.length, 1);
});

test("over the Aani cap: not offered, with the reason; card is unaffected", () => {
  assert.equal(methodProblem("aani", AANI_MAX_FILS), null);
  assert.match(methodProblem("aani", AANI_MAX_FILS + 1)!, /at most AED\u00a050,000\.00/);
  assert.equal(methodProblem("card", AANI_MAX_FILS + 1), null);
});

test("old records without a method are card payments; card outcomes are unchanged", () => {
  const { method: _m, ...old } = terms;
  assert.equal(methodOf(old as Terms), "card");
  assert.equal(simNext({ state: "STARTED" }, "pay", T0), "CAPTURED");
  assert.equal(simNext({ state: "STARTED" }, "cancel", T0), "REVERSED");
  assert.throws(() => simNext({ state: "STARTED" }, "approve", T0), /card outcome/);
});

test("flag off: no card or Aani button and no payment pages", () => {
  assert.equal(paymentsOn({ VERCEL_ENV: "production" }), false);
  assert.equal(cardButtonVisible({ enabled: false, campaigns: [] }), false);
});
