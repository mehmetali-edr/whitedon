// R03 group B: provider answers (fixtures shaped like the documented N-Genius API), the Aani simulator,
// bounded re-query, share links apart from payment links, and the IBAN transfer test.
import test from "node:test";
import assert from "node:assert/strict";
import { ngCreateAnswer, ngErrorText, ngOrderAnswer, requeryDelay } from "../lib/payments/ngeniusModel.ts";
import { mapState, simNext } from "../lib/payments/model.ts";
import { payLink, previewText, publicRef, shareLink, shareToken, validToken } from "../lib/payments/share.ts";
import { matchStatement, parseStatement, transferReference, validReference } from "../lib/payments/iban.ts";

const CREATE = { _id: "urn:order:76fb", _links: { self: { href: "https://api-gateway.sandbox.ngenius-payments.com/transactions/outlets/o1/orders/76fb" }, payment: { href: "https://paypage.sandbox.ngenius-payments.com/?code=abc" } }, action: "PURCHASE", amount: { currencyCode: "AED", value: 100000 }, merchantOrderReference: "P1", reference: "76fb-1c2d", outletId: "o1", _embedded: { payment: [{ state: "STARTED" }] } };
const QUERY = (state: string, refunds: { value: number; state: string }[] = []) => ({ ...CREATE, _embedded: { payment: [{ state, _embedded: { "cnp:refund": refunds.map((r) => ({ amount: { currencyCode: "AED", value: r.value }, state: r.state })) } }] } });

test("B2: N-Genius create answer: reference and an https payment page, or a plain refusal", () => {
  assert.deepEqual(ngCreateAnswer(CREATE), { reference: "76fb-1c2d", payUrl: "https://paypage.sandbox.ngenius-payments.com/?code=abc" });
  assert.throws(() => ngCreateAnswer({ ...CREATE, _links: { payment: { href: "http://x" } } }), /payment page/);
  assert.throws(() => ngCreateAnswer({ _links: CREATE._links }), /payment page/);
});

test("B2: N-Genius query answer: states, refunds (failed ones ignored) and our own reference", () => {
  const o = ngOrderAnswer(QUERY("CAPTURED"), "o1");
  assert.equal(o.reference, "76fb-1c2d");
  assert.equal(o.amountFils, 100000);
  assert.equal(o.merchantOrder, "P1");
  assert.equal(mapState(o), "succeeded");
  assert.equal(mapState(ngOrderAnswer(QUERY("AUTHORISED"), "o1")), "pending", "a hold is not a charge");
  assert.equal(mapState(ngOrderAnswer(QUERY("FAILED"), "o1")), "failed");
  const r = ngOrderAnswer(QUERY("PARTIALLY_REFUNDED", [{ value: 20000, state: "SUCCESS" }, { value: 5000, state: "FAILED" }]), "o1");
  assert.equal(r.refundedFils, 20000);
  assert.equal(mapState(r), "refunded_partial");
  assert.equal(ngOrderAnswer({ reference: "x" }, "o1").state, "UNKNOWN");
});

test("B2: N-Genius errors in plain words, never the raw body", () => {
  assert.match(ngErrorText(401, null), /credentials/);
  assert.match(ngErrorText(404, null), /does not know/);
  assert.match(ngErrorText(422, { errors: [{ errorCode: "invalidAmount", message: "4111 1111 1111 1111 bad" }] }), /refused the order \(invalidAmount\)/);
  assert.ok(!ngErrorText(422, { errors: [{ errorCode: "x", message: "4111 1111 1111 1111" }] }).includes("4111"));
  assert.match(ngErrorText(503, null), /Nothing was charged/);
});

test("B2: the Aani simulator gives the same result for the same input", () => {
  const o = { state: "STARTED", method: "aani" as const, expiresAt: 1000 };
  for (const [out, want] of [["approve", "PURCHASED"], ["decline", "FAILED"], ["expire", "EXPIRED"]] as const) {
    assert.equal(simNext(o, out, 500), want);
    assert.equal(simNext(o, out, 500), want);
  }
  assert.throws(() => simNext(o, "approve", 1000), /expired/);
  assert.equal(simNext({ state: "PURCHASED", method: "aani" }, "decline", 10), "PURCHASED", "a second answer changes nothing");
});

test("B2: an open order is asked again on a bounded schedule", () => {
  assert.equal(requeryDelay(0), 5000);
  assert.equal(requeryDelay(11), 5000);
  assert.equal(requeryDelay(12), 15000);
  assert.equal(requeryDelay(24), null);
  const total = Array.from({ length: 30 }, (_, i) => requeryDelay(i)).filter((x) => x !== null).length;
  assert.equal(total, 24, "at most 24 automatic checks, then by hand");
});

test("B3: payment links and share links are different things; previews name the gift only with consent", () => {
  assert.equal(payLink("https://w.app", "engineering-scholarships"), "https://w.app/pay-card?campaign=engineering-scholarships");
  const t = shareToken();
  assert.ok(validToken(t));
  assert.equal(shareLink("https://w.app", t), "https://w.app/pay-card/s/" + t);
  assert.notEqual(shareToken(), t);
  assert.equal(publicRef("TEST-20270101-4F2A9C01"), "4F2A-9C01");
  assert.equal(publicRef(undefined), null);
  const p = { title: "Scholarships", amount: "AED 1,000.00", purpose: "zakat" };
  assert.match(previewText(p, true).description, /AED 1,000\.00/);
  const generic = previewText(p, false);
  assert.ok(!JSON.stringify(generic).includes("1,000") && !JSON.stringify(generic).includes("Scholarships"));
  for (const x of [previewText(p, true), generic]) assert.ok(!/anonymous/i.test(JSON.stringify(x)));
});

test("B4: transfer references are unique-looking, typo-proof, and statements match by reference and amount", () => {
  const r1 = transferReference(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])), r2 = transferReference(new Uint8Array([9, 9, 9, 9, 9, 9, 9, 9]));
  assert.ok(validReference(r1) && validReference(r2));
  assert.notEqual(r1, r2);
  const typo = r1.slice(0, 5) + (r1[5] === "A" ? "B" : "A") + r1.slice(6);
  assert.equal(validReference(typo), false);
  const expected = [{ ref: r1, amountFils: 100000, campaign: 9, purpose: "zakat" }, { ref: r2, amountFils: 5000, campaign: 1, purpose: "sadaqah" }];
  const csv = `id,date,amount,currency,text
L1,2027-01-02,1000.00,AED,Zakat ${r1}
L2,2027-01-02,49.00,AED,${r2}
L3,2027-01-02,1000.00,AED,Zakat ${r1}
L4,2027-01-02,10.00,AED,no reference
L5,2027-01-02,10.00,AED,${typo}
L1,2027-01-02,1000.00,AED,Zakat ${r1}
L6,2027-01-02,10.00,USD,${r2}`;
  const m = matchStatement(parseStatement(csv), expected);
  assert.deepEqual(m.matched.map((x) => x.line.id), ["L1"]);
  const why = Object.fromEntries(m.review.map((x) => [x.line.id + (x.reason.includes("twice") ? "*" : ""), x.reason]));
  assert.match(why.L2, /amount is 49\.00, not 50\.00/);
  assert.match(why.L3, /already paid/);
  assert.match(why.L4, /no WhiteDon reference/);
  assert.match(why.L5, /typo/);
  assert.match(why["L1*"], /twice/);
  assert.match(why.L6, /currency is USD/);
});

test("B4: the synthetic statement gives one match and four lines for review, the same every time", async () => {
  const { synthStatement } = await import("../lib/payments/iban.ts");
  const ref = transferReference(new Uint8Array([3, 1, 4, 1, 5, 9, 2, 6]));
  const e = { ref, amountFils: 100000, campaign: 9, purpose: "zakat" };
  const csv = synthStatement(e, "2027-01-01", "S1");
  assert.equal(csv, synthStatement(e, "2027-01-01", "S1"));
  const m = matchStatement(parseStatement(csv), [e]);
  assert.equal(m.matched.length, 1);
  assert.deepEqual(m.review.map((r) => r.reason.split(" ").slice(0, 3).join(" ")), ["the amount is", "the reference has", "no WhiteDon reference", "the same statement"]);
  const again = matchStatement(parseStatement(csv), [{ ...e, matched: "S1-1" }]);
  assert.equal(again.matched.length, 0, "a transfer is matched once");
  assert.match(again.review[0].reason, /already paid/);
});
