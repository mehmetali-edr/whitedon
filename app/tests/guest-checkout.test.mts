// Card payment test: one verification rule, idempotent, never trusting the return page or a request body.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EXAMPLE_FEE_NOTE, aedToFils, amounts, applyOrder, exampleFee, filsText, joinAmounts, mapState, steps, type PaymentRecord, type ProviderOrder } from "../lib/payments/model.ts";
import { publicTotals } from "../lib/publicTotals.ts";
import fixture from "./fixtures/campaign-3000000006.json" with { type: "json" };

const terms = { campaign: 3000000006, slug: "engineering-scholarships", title: "Scholarships for 40 engineering students", recipient: "Tolvarin Builders Fund", purpose: "zakat" as const, amountFils: 100000, currency: "AED" as const, feeFils: exampleFee(100000), feeNote: "example" };
const rec = (o: Partial<PaymentRecord> = {}): PaymentRecord => ({ id: "P".repeat(24), provider: "simulated", providerOrder: "SIM-1", outlet: "simulated-outlet", terms, state: "pending", refundedFils: 0, events: [], createdAt: 1, updatedAt: 1, ...o });
const order = (o: Partial<ProviderOrder> = {}): ProviderOrder => ({ outlet: "simulated-outlet", reference: "SIM-1", action: "PURCHASE", amountFils: 100000, currency: "AED", state: "CAPTURED", refundedFils: 0, ...o });
let n = 0;
const no = () => "TEST-" + ++n;

test("amounts: AED in whole fils; 1,000 AED is 100000 fils", () => {
  assert.equal(aedToFils("1000"), 100000);
  assert.equal(aedToFils("1,000.50"), 100050);
  assert.equal(aedToFils("0.1"), 10);
  for (const bad of ["", "-5", "1.234", "abc", "0", "1e3", null]) assert.equal(aedToFils(bad), null, String(bad));
  assert.equal(filsText(100000), "AED\u00a01,000.00");
  assert.doesNotMatch(filsText(162413), / /, "the currency and the number stay on one line");
  assert.equal(joinAmounts("created for AED 1,000.00"), "created for AED\u00a01,000.00");
  assert.doesNotMatch(EXAMPLE_FEE_NOTE, /AED \d/);
  assert.equal(exampleFee(100000), 2850);
});

test("the same provider event three times: one record, one receipt", () => {
  let r = rec();
  for (const src of ["return", "webhook", "poll"] as const) r = applyOrder(r, order(), src, 10, no);
  assert.equal(r.state, "succeeded");
  assert.equal(r.receiptNo, "TEST-1");
  assert.equal(r.events.length, 1, "duplicates add nothing");
});

test("opening the success page alone creates nothing: only the provider's order counts", () => {
  // the return page reads the order; the provider still says STARTED
  const r = applyOrder(rec(), order({ state: "STARTED" }), "return", 10, no);
  assert.equal(r.state, "pending");
  assert.equal(r.receiptNo, undefined);
  // an authorisation is a hold on the card, not a completed charge
  assert.equal(mapState(order({ state: "AUTHORISED" })), "pending");
});

test("wrong amount, currency, outlet, reference or type: review, no receipt", () => {
  const cases: [Partial<ProviderOrder>, RegExp][] = [
    [{ amountFils: 1000 }, /amount/], [{ currency: "USD" }, /currency/], [{ outlet: "other" }, /outlet/], [{ reference: "SIM-2" }, /reference/], [{ action: "AUTH" }, /type/],
  ];
  for (const [o, why] of cases) {
    const r = applyOrder(rec(), order(o), "webhook", 10, no);
    assert.equal(r.state, "needs_review");
    assert.match(r.review!, why);
    assert.equal(r.receiptNo, undefined);
    // once on review, a later good event does not clear it silently
    assert.equal(applyOrder(r, order(), "poll", 11, no).state, "needs_review");
  }
});

test("a late success after pending is applied; a late pending after success is ignored", () => {
  let r = applyOrder(rec(), order({ state: "STARTED" }), "poll", 10, no);
  r = applyOrder(r, order({ state: "CAPTURED" }), "webhook", 20, no);
  assert.equal(r.state, "succeeded");
  const again = applyOrder(r, order({ state: "STARTED" }), "poll", 30, no);
  assert.equal(again.state, "succeeded");
  assert.equal(again.receiptNo, r.receiptNo);
});

test("cancel and decline: no receipt, nothing reaches the charity", () => {
  const c = applyOrder(rec(), order({ state: "REVERSED" }), "return", 10, no);
  assert.equal(c.state, "cancelled");
  assert.equal(c.receiptNo, undefined);
  assert.equal(applyOrder(rec(), order({ state: "FAILED" }), "return", 10, no).state, "failed");
  assert.equal(steps(c)[0].done, null);
});

test("partial refund: 1,000 − 200 = 800 before fees; a full refund leaves nothing", () => {
  let r = applyOrder(rec(), order(), "return", 10, no);
  r = applyOrder(r, order({ refundedFils: 20000 }), "webhook", 20, no);
  assert.equal(r.state, "refunded_partial");
  const a = amounts(r);
  assert.equal(a.kept, 80000);
  assert.equal(a.net, 80000 - terms.feeFils);
  r = applyOrder(r, order({ refundedFils: 100000 }), "webhook", 30, no);
  assert.equal(r.state, "refunded");
  assert.deepEqual([amounts(r).kept, amounts(r).fee, amounts(r).net], [0, 0, 0]);
  assert.equal(applyOrder(r, order({ refundedFils: 20000 }), "poll", 40, no).refundedFils, 100000, "an older refund total never lowers it");
  assert.equal(applyOrder(rec(), order({ refundedFils: 200000 }), "poll", 10, no).state, "needs_review");
});

test("chargeback is its own state", () => {
  const r = applyOrder(applyOrder(rec(), order(), "return", 10, no), order({ chargeback: true }), "webhook", 20, no);
  assert.equal(r.state, "chargeback");
});

test("the four steps: never 'delivered' without a delivery record", () => {
  let r = applyOrder(rec(), order(), "return", 10, no);
  let s = steps(r);
  assert.ok(s[0].done);
  assert.deepEqual(s.slice(1).map((x) => x.done), [null, null, null]);
  assert.match(s[1].waiting, /^Waiting: /);
  r = { ...r, delivered: { at: 50, source: "x", evidence: "y" } };
  assert.equal(steps(r)[3].done, null, "a delivery without settlement and allocation is not shown as delivered");
  r = { ...r, settled: { at: 20, source: "x", evidence: "s" }, allocated: { at: 30, source: "x", evidence: "a" } };
  s = steps(r);
  assert.ok(s.every((x) => x.done));
});

test("card payments never touch on-chain totals", () => {
  const before = JSON.stringify(publicTotals(fixture as never));
  applyOrder(rec(), order(), "return", 10, no);
  assert.equal(JSON.stringify(publicTotals(fixture as never)), before);
});
