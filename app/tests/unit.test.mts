// Unit tests for the pure auditor rules. Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { crossChecks, orderChecks, ORDER_HOLD_POINTS, REVIEW_LIMIT, type MatchOrder, type RuleInvoice } from "../lib/auditRules.ts";
import { SUPPLIERS, validEttn, validVkn } from "../lib/suppliers.ts";

const T = 1_800_000_000;
const inv = (o: Partial<RuleInvoice>): RuleInvoice => ({ pda: "p" + Math.random(), campaign: 1, payee: SUPPLIERS[0].key, amount: 1000, description: "60 × Hygiene kit @ $18", time: T, status: "pending", ...o });
const ids = (f: { id: string }[]) => f.map((x) => x.id);

test("tax number check digit", () => {
  for (const s of SUPPLIERS) assert.ok(validVkn(s.vkn), s.name);
  assert.equal(validVkn("4820193753"), false);
  assert.equal(validVkn("123"), false);
});

test("ETTN format", () => {
  assert.ok(validEttn("f47ac10b-58cc-4372-a567-0e02b2c3d479"));
  assert.equal(validEttn("not-an-ettn"), false);
});

test("split: two invoices just under the limit from one supplier within 14 days", () => {
  const a = inv({ amount: 3000, description: "100 × Blanket @ $30", time: T - 3 * 86400 });
  const b = inv({ amount: 2800, description: "93 × Tent peg kit @ $30" });
  assert.ok(ids(crossChecks(b, [a, b])).includes("split"));
});

test("no split when one is far apart in time or from another supplier", () => {
  const a = inv({ amount: 3000, time: T - 30 * 86400, description: "a × x @ 1" });
  const c = inv({ amount: 3000, payee: SUPPLIERS[1].key, description: "c × y @ 1" });
  const b = inv({ amount: 2800, description: "b × z @ 1" });
  assert.ok(!ids(crossChecks(b, [a, b, c])).includes("split"));
});

test("no split for a single invoice above the limit", () => {
  const b = inv({ amount: REVIEW_LIMIT + 100 });
  assert.ok(!ids(crossChecks(b, [b])).includes("split"));
});

test("duplicate billing: same supplier, item and total", () => {
  const a = inv({ amount: 1080 });
  const b = inv({ amount: 1080, description: "60 × hygiene kit @ $18" });
  assert.ok(ids(crossChecks(b, [a, b])).includes("duplicate"));
  const vetoed = inv({ amount: 1080, status: "vetoed" });
  assert.ok(!ids(crossChecks(b, [vetoed, b])).includes("duplicate"));
});

test("reused invoice number from the same supplier", () => {
  const a = inv({ campaign: 2, description: "10 × Book @ $5", amount: 50 });
  const b = inv({});
  const metas = { [a.pda]: { invoiceNo: "KSL-1", vkn: SUPPLIERS[0].vkn, date: "" }, [b.pda]: { invoiceNo: "KSL-1", vkn: SUPPLIERS[0].vkn, date: "" } };
  assert.ok(ids(crossChecks(b, [a, b], metas)).includes("invoice-no"));
});

test("reused ETTN is caught, wrong tax number is caught, future date is caught", () => {
  const e = "f47ac10b-58cc-4372-a567-0e02b2c3d479";
  const a = inv({ description: "1 × a @ 1", amount: 1 });
  const b = inv({});
  const metas = {
    [a.pda]: { invoiceNo: "A", vkn: "", date: "", ettn: e },
    [b.pda]: { invoiceNo: "B", vkn: SUPPLIERS[1].vkn, date: new Date((T + 5 * 86400) * 1000).toISOString().slice(0, 10), ettn: e.toUpperCase() },
  };
  const f = ids(crossChecks(b, [a, b], metas, T));
  assert.ok(f.includes("ettn"));
  assert.ok(f.includes("vkn"));
  assert.ok(f.includes("date"));
});

// ---------------------------------------------------------------- purchase-order matching
const po = (o: Partial<MatchOrder> = {}): MatchOrder => ({
  id: "PO-AAAAA", campaign: 1, supplierKey: SUPPLIERS[0].key, vkn: SUPPLIERS[0].vkn,
  line: { item: "Hygiene kit", qty: 60, unitPrice: 18 }, total: 1080, date: "2026-12-10", status: "confirmed", confirm: { by: "wallet" }, ...o,
});
const m = (o: Record<string, string> = {}) => ({ invoiceNo: "KSL-9", vkn: SUPPLIERS[0].vkn, date: "2026-12-12", order: "PO-AAAAA", ...o });
const held = (f: { points: number }[]) => f.some((x) => x.points >= ORDER_HOLD_POINTS);

test("an invoice that matches its confirmed order passes", () => {
  const f = orderChecks(inv({ amount: 1080, description: "60 × Hygiene kit @ $18" }), m(), [po()]);
  assert.deepEqual(f, []);
});
test("fewer units or a lower price than ordered is fine", () => {
  assert.deepEqual(orderChecks(inv({ amount: 850, description: "50 × Hygiene kit @ $17" }), m(), [po()]), []);
});
test("an invoice dated before its order is held (old receipt)", () => {
  const f = orderChecks(inv({ amount: 1080 }), m({ date: "2026-11-02" }), [po()]);
  assert.ok(ids(f).includes("order-date"));
  assert.ok(held(f));
});
test("more units, a higher price, another item or a higher total is held", () => {
  assert.ok(ids(orderChecks(inv({ amount: 1260, description: "70 × Hygiene kit @ $18" }), m(), [po()])).includes("order-qty"));
  const p = orderChecks(inv({ amount: 1320, description: "60 × Hygiene kit @ $22" }), m(), [po()]);
  assert.ok(ids(p).includes("order-price") && ids(p).includes("order-total") && held(p));
  assert.ok(ids(orderChecks(inv({ amount: 1080, description: "60 × Thermal blanket @ $18" }), m(), [po()])).includes("order-item"));
});
test("wrong supplier wallet, cancelled, reused or unknown order is held", () => {
  assert.ok(held(orderChecks(inv({ amount: 1080, payee: SUPPLIERS[1].key }), m(), [po()])));
  assert.ok(held(orderChecks(inv({ amount: 1080 }), m(), [po({ status: "cancelled" })])));
  assert.ok(ids(orderChecks(inv({ amount: 1080 }), m(), [po({ invoice: "other-invoice" })])).includes("order-reused"));
  assert.ok(held(orderChecks(inv({ amount: 1080 }), m({ order: "PO-ZZZZZ" }), [po()])));
});
test("no order is flagged, unconfirmed order is flagged, neither alone holds", () => {
  const none = orderChecks(inv({}), m({ order: "" }), [po()]);
  assert.deepEqual(ids(none), ["no-order"]);
  assert.ok(!held(none));
  const unc = orderChecks(inv({ amount: 1080 }), m(), [po({ confirm: undefined, status: "open" })]);
  assert.deepEqual(ids(unc), ["order-unconfirmed"]);
  assert.ok(!held(unc));
});
