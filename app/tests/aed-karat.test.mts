// AED display (fixed peg) and gold by karat.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CURRENCIES, both, money, rateLine, snapOf } from "../lib/currency.ts";
import { EMPTY_MANUAL, calcZakat, compareBases, pureGoldG, pureMg, readSaved } from "../lib/zakatCalc.ts";

test("AED is offered and uses the dirham's fixed peg, labelled as such", () => {
  assert.ok(CURRENCIES.includes("AED"));
  const s = snapOf(null, "AED")!;
  assert.equal(s.rate, 3.6725);
  assert.match(s.source, /peg/);
  assert.equal(money(1000, s), "AED\u00a03,672.50");
  assert.equal(money(0.1 + 0.2, s), "AED\u00a01.10");
  assert.equal(both(100, s), "$100.00 (≈ AED\u00a0367.25 at the fixed peg of 3.6725 dirhams per dollar)");
  assert.match(rateLine(s), /1 USD = 3.6725 AED/);
  // works with or without the ECB table (the ECB publishes no dirham rate)
  assert.deepEqual(snapOf({ rates: { EUR: 0.9 }, date: "2026-12-24", source: "ECB" }, "AED"), s);
});

test("24 g of 22-karat gold is 22 g of pure gold", () => {
  assert.equal(pureMg(24, 22), 22000);
  assert.equal(pureGoldG({ ...EMPTY_MANUAL, gold22G: 24 }), 22);
  assert.equal(pureGoldG({ ...EMPTY_MANUAL, gold18G: 10 }), 7.5);
  assert.equal(pureGoldG({ ...EMPTY_MANUAL, gold21G: 8 }), 7);
  assert.equal(pureGoldG({ ...EMPTY_MANUAL, goldG: 10, gold22G: 24, gold18G: 4 }), 35);
  // milligram rounding, no float dust: 0.1 g of 22k = 0.092 g (91.67 mg rounds to 92)
  assert.equal(pureGoldG({ ...EMPTY_MANUAL, gold22G: 0.1 }), 0.092);
  assert.equal(pureMg(-5, 22), 0);
});

test("the calculation values gold at its pure weight and says so", () => {
  const base = { goldUsdPerG: 100, silverUsdPerG: 1, walletsReal: 0, walletsTest: 0, connectedTest: 0, includeTest: false, goldState: "live" as const, silverState: "live" as const, basis: "gold" as const };
  const c = calcZakat({ ...base, manual: { ...EMPTY_MANUAL, gold22G: 24 } });
  const g = c.rows.find((r) => r.key === "gold")!;
  assert.equal(g.cents, 220000);
  assert.equal(g.note, "24 g 22k = 22 g pure");
  // nisab options are unchanged: 85 g, 80.18 g, 595 g
  assert.deepEqual(compareBases({ ...base, manual: EMPTY_MANUAL }).map((x) => x.grams), [85, 80.18, 595]);
});

test("a list saved before karats keeps its meaning: its gold counts as pure", () => {
  const old = JSON.stringify({ v: { goldG: 40, silverG: 0, cash: 9000, invest: 0, business: 0, owed: 0, debts: 0 }, basis: "gold", chosen: true });
  const s = readSaved(old);
  assert.equal(s.v.goldG, 40);
  assert.equal(s.v.gold22G, 0);
  assert.equal(pureGoldG(s.v), 40);
});
