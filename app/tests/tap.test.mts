// Tap (test mode): the charge is read back from Tap and checked like any provider order.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { TAP_OUTLET, filsToTap, tapHashInput, tapHashOk, tapKeyProblem, tapOrder, tapState, type TapCharge } from "../lib/payments/tapModel.ts";
import { applyOrder, type PaymentRecord } from "../lib/payments/model.ts";

const terms = { campaign: 3000000006, slug: "engineering-scholarships", title: "Scholarships", recipient: "Tolvarin Builders Fund", purpose: "zakat" as const, method: "card" as const, amountFils: 100000, currency: "AED" as const, feeFils: 2850, feeNote: "example" };
const rec = (): PaymentRecord => ({ id: "T".repeat(24), provider: "tap", providerOrder: "chg_TS01", outlet: TAP_OUTLET, merchantOrder: "wd-abc", terms, state: "pending", refundedFils: 0, events: [], createdAt: 1, updatedAt: 1 });
const charge = (o: Partial<TapCharge> = {}): TapCharge => ({ id: "chg_TS01", status: "CAPTURED", live_mode: false, amount: 1000, currency: "AED", reference: { order: "wd-abc", gateway: "g1", payment: "p1" }, transaction: { created: "1735460000000" }, ...o });
let n = 0;
const no = () => "TEST-T" + ++n;

test("keys: only Tap test secret keys; a live key is refused", () => {
  assert.equal(tapKeyProblem(("sk_test_" + "fake".repeat(6))), null);
  assert.match(tapKeyProblem("sk_live_abcdefghijklmnop")!, /live Tap key is refused/);
  assert.equal(tapKeyProblem(undefined), "not set");
  assert.match(tapKeyProblem("pk_test_EtHFV4BuPQokJT6jiROls87Y")!, /not a Tap test secret key/);
});

test("amounts and states", () => {
  assert.equal(filsToTap(100000), 1000);
  assert.equal(filsToTap(138574), 1385.74);
  assert.deepEqual(["INITIATED", "CAPTURED", "DECLINED", "RESTRICTED", "CANCELLED", "ABANDONED", "VOID", "TIMEDOUT", "UNKNOWN", "weird"].map(tapState),
    ["STARTED", "CAPTURED", "FAILED", "FAILED", "REVERSED", "REVERSED", "REVERSED", "EXPIRED", "UNKNOWN", "UNKNOWN"]);
});

test("success: CAPTURED in test mode with every term matching gives one record", () => {
  let r = applyOrder(rec(), tapOrder(charge({ status: "INITIATED" })), "poll", 10, no);
  assert.equal(r.state, "pending");
  // return page, webhook and a refresh all read the same charge: one record, one receipt
  for (const src of ["return", "webhook", "poll"] as const) r = applyOrder(r, tapOrder(charge()), src, 20, no);
  assert.equal(r.state, "succeeded");
  assert.equal(r.events.filter((e) => e.state === "succeeded").length, 1);
  assert.ok(r.receiptNo);
});

test("decline, cancel, abandon, time-out: no receipt", () => {
  for (const [status, want] of [["DECLINED", "failed"], ["CANCELLED", "cancelled"], ["ABANDONED", "cancelled"], ["TIMEDOUT", "cancelled"]] as const) {
    const r = applyOrder(rec(), tapOrder(charge({ status })), "return", 10, no);
    assert.equal(r.state, want, status);
    assert.equal(r.receiptNo, undefined);
  }
  // an unclear answer never moves a waiting payment, and opens nothing new: it stays pending and is checked again
  assert.equal(applyOrder(rec(), tapOrder(charge({ status: "UNKNOWN" })), "poll", 10, no).state, "pending");
});

test("wrong amount, currency, charge id, our reference, or a live-mode charge: review, no receipt", () => {
  const cases: [Partial<TapCharge>, RegExp][] = [
    [{ amount: 10 }, /amount/], [{ currency: "KWD" }, /currency/], [{ id: "chg_OTHER" }, /order reference/],
    [{ reference: { order: "wd-zzz" } }, /our order reference/], [{ live_mode: true }, /not a Tap test-mode charge/], [{ live_mode: undefined }, /not a Tap test-mode charge/],
  ];
  for (const [o, why] of cases) {
    const r = applyOrder(rec(), tapOrder(charge(o)), "webhook", 10, no);
    assert.equal(r.state, "needs_review", JSON.stringify(o));
    assert.match(r.review!, why);
    assert.equal(r.receiptNo, undefined);
  }
});

test("webhook hashstring: HMAC-SHA256 with the secret key over Tap's documented fields", () => {
  const key = ("sk_test_" + "fake".repeat(6));
  const c = charge();
  assert.equal(tapHashInput(c), "x_idchg_TS01x_amount1000.00x_currencyAEDx_gateway_referenceg1x_payment_referencep1x_statusCAPTUREDx_created1735460000000");
  const good = createHmac("sha256", key).update(tapHashInput(c)).digest("hex");
  assert.equal(tapHashOk(c, good, key), true);
  assert.equal(tapHashOk(c, good.replace(/.$/, good.endsWith("0") ? "1" : "0"), key), false);
  assert.equal(tapHashOk({ ...c, status: "DECLINED" }, good, key), false, "a changed body no longer matches");
  assert.equal(tapHashOk(c, null, key), false);
});

test("Tap's own reason reaches the record (from a real test charge: Visa 1019, 01/39, 3-D Secure authenticated, DECLINED 515)", () => {
  const real = charge({ status: "DECLINED", response: { code: "515", message: "Declined, Tap" } });
  const r = applyOrder(rec(), tapOrder(real), "webhook", 10, no);
  assert.equal(r.state, "failed");
  assert.equal(r.reason, "declined by Tap itself, not by the card's bank (Tap code 515)");
  assert.match(r.events.at(-1)!.note, /Tap code 515/);
  assert.equal(tapOrder(charge({ response: { code: "000", message: "Captured" } })).reason, undefined);
  assert.equal(tapOrder(charge({ status: "DECLINED", response: { code: "599" } })).reason, "Tap code 599");
});
