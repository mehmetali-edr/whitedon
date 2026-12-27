// Display currencies and the nisab comparison (lib/currency, lib/zakatCalc).
import { test } from "node:test";
import assert from "node:assert/strict";
import { both, money, snapOf } from "../lib/currency.ts";

const t = { rates: { TRY: 51.604, EUR: 0.93502, GBP: 0.78278 }, date: "2026-12-24", source: "the European Central Bank reference rate (via frankfurter.dev)" };

test("a dollar amount shown in lira keeps the dollar figure, the rate's source and date", () => {
  const s = snapOf(t, "TRY");
  assert.equal(money(100, s), "₺5.160,40");
  assert.equal(both(100, s), "$100.00 (≈ ₺5.160,40 at the European Central Bank reference rate of 2026-12-24)");
});
test("no rate: dollars only, never a made-up conversion", () => {
  assert.equal(snapOf({ ...t, rates: {} }, "EUR"), null);
  assert.equal(both(100, null), "$100.00");
});
test("an old report uses the rate stored with it, not today's", () => {
  const then = { currency: "EUR" as const, rate: 0.9, date: "2026-01-02", source: "x" };
  assert.equal(money(100, then), "€90,00");
});

test("gold vs silver side by side; no live price means 'needs review', not a made-up value", async () => {
  const { calcZakat, compareBases, EMPTY_MANUAL } = await import("../lib/zakatCalc.ts");
  const base = { manual: { ...EMPTY_MANUAL, cash: 3000, goldG: 10 }, goldUsdPerG: 100, silverUsdPerG: 1, walletsReal: 0, walletsTest: 0, connectedTest: 0, includeTest: false, priceSource: "pyth" as const };
  const [gold, goldTr, silver] = compareBases(base);
  assert.deepEqual([gold.nisab, gold.above, silver.nisab, silver.above, silver.due], [850000, false, 59500, true, 10000]);
  // Diyanet (Turkey) 80.18 g: offered beside 85 g with its source, never preselected
  assert.deepEqual([goldTr.basis, goldTr.grams, goldTr.nisab], ["goldTr", 80.18, 801800]);
  assert.match(goldTr.source, /Diyanet/);
  const off = calcZakat({ ...base, basis: "gold", priceSource: "fallback", unpriced: 2 });
  assert.equal(off.nisabReview, true);
  assert.equal(off.assets, 300000); // the 10 g of gold are not counted at a demo price
  assert.deepEqual(off.review.map((r) => r.key), ["gold", "unpriced"]);
});
