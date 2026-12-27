// Price checks never sound reassuring on demo data alone (lib/priceRules).
import { test } from "node:test";
import assert from "node:assert/strict";
import { indexFor, priceCheck, type PricePoint } from "../lib/priceRules.ts";

const day = new Date().toISOString().slice(0, 10);
const pt = (unitPrice: number, source: PricePoint["source"]): PricePoint => ({ item: "blanket", unit: "piece", unitPrice, date: day, source });

test("demo-only data: the check is 'unknown', not a pass", () => {
  const c = priceCheck([pt(10, "seed"), pt(11, "demo")], "blanket", "piece", 10.5);
  assert.equal(c.level, "unknown");
  assert.doesNotMatch(c.reason, /within|fair|fine|ok\b/i);
  assert.match(c.reason, /Demo data only/);
});
test("a demo point is counted apart from a real purchase", () => {
  const s = indexFor([pt(10, "seed"), pt(11, "demo"), pt(12, "invoice")], "blanket", "piece")!;
  assert.deepEqual([s.count, s.seedCount, s.demoCount], [3, 2, 1]);
  assert.equal(priceCheck([pt(10, "invoice"), pt(10, "demo")], "blanket", "piece", 10).level, "ok");
});
test("a demo-only overprice is still flagged", () => {
  assert.equal(priceCheck([pt(10, "seed")], "blanket", "piece", 20).level, "hold");
});
test("old points only: no index row, so no judgement", () => {
  assert.equal(indexFor([{ ...pt(10, "invoice"), date: "2020-01-01" }], "blanket", "piece"), null);
});
