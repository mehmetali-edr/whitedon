// Unit tests for the pure auditor rules. Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { crossChecks, REVIEW_LIMIT, type RuleInvoice } from "../lib/auditRules.ts";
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
