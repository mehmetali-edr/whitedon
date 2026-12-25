// Unit tests for the price reference rules (lib/priceRules.ts). Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { indexFor, normItem, normUnit, priceCheck, quoteChecks, pricePoints, disasterFor, type Disaster, type PricePoint } from "../lib/priceRules.ts";

const NOW = Date.parse("2026-12-18T12:00:00Z");
const pt = (unitPrice: number, date: string, o: Partial<PricePoint> = {}): PricePoint => ({ item: "Family tent (4-person)", unit: "piece", unitPrice, date, source: "invoice", ...o });
// Before the disaster tents cost ~170; after it, in the disaster city, ~250.
const POINTS: PricePoint[] = [
  pt(160, "2026-06-01"), pt(170, "2026-07-10"), pt(175, "2026-08-20", { source: "seed" }), pt(180, "2026-09-15"), pt(165, "2026-10-30"),
  pt(245, "2026-11-25", { city: "Kestovar" }), pt(255, "2026-12-01", { city: "Kestovar" }), pt(250, "2026-12-05", { city: "Kestovar" }),
  pt(250, "2026-12-07", { city: "Kestovar" }), pt(260, "2026-12-09", { city: "Kestovar" }), pt(248, "2026-12-11", { city: "Kestovar" }),
  pt(15, "2026-12-01", { item: "Roof insulation (m²)", unit: "m2" }),
];
const QUAKE: Disaster[] = [{ id: "q", name: "Test quake", start: "2026-11-20", days: 120, campaigns: [1], cities: ["Kestovar"] }];

test("names and units are normalised", () => {
  assert.equal(normItem("çadır"), "Family tent (4-person)");
  assert.equal(normItem("TENT"), "Family tent (4-person)");
  assert.equal(normUnit("adet"), "piece");
  assert.equal(normUnit("Pcs"), "piece");
  assert.equal(normUnit("m2"), "m²");
});

test("index: median, min, max, count, seed count and last date for one item + unit", () => {
  const s = indexFor(POINTS, "tent", "piece", NOW)!;
  assert.equal(s.count, 11);
  assert.equal(s.seedCount, 1);
  assert.equal(s.min, 160);
  assert.equal(s.max, 260);
  assert.equal(s.median, 245);
  assert.equal(s.lastDate, "2026-12-11");
  assert.equal(indexFor(POINTS, "Roof insulation", "m²", NOW)!.count, 1);
  assert.equal(indexFor(POINTS, "tent", "box", NOW), null);
});

test("within 20% passes, over 20% flags, over 50% holds", () => {
  assert.equal(priceCheck(POINTS, "tent", "piece", 250, { at: NOW, disasters: [] }).level, "ok");
  const flag = priceCheck(POINTS, "tent", "piece", 310, { at: NOW, disasters: [] });
  assert.equal(flag.level, "flag");
  assert.equal(pricePoints(flag), 20);
  const hold = priceCheck(POINTS, "tent", "piece", 380, { at: NOW, disasters: [] });
  assert.equal(hold.level, "hold");
  assert.equal(pricePoints(hold), 60);
  assert.match(hold.reason, /Held until every signer/);
});

test("in a disaster's surge window the pre-disaster baseline is used", () => {
  // 250 looks normal against today's surged index, but it is ~47% over the 170 baseline.
  const c = priceCheck(POINTS, "tent", "piece", 250, { campaign: 1, at: NOW, disasters: QUAKE });
  assert.equal(c.basis, "pre-disaster baseline");
  assert.equal(c.stats!.median, 170);
  assert.equal(c.level, "flag");
  assert.ok(c.current && c.current.median > 200);
  // Another campaign far from the disaster is compared with the normal index.
  assert.equal(priceCheck(POINTS, "tent", "piece", 250, { campaign: 4, city: "Marrowick", at: NOW, disasters: QUAKE }).basis, "index");
  // After the window it is over.
  assert.equal(disasterFor(1, undefined, Date.parse("2027-04-01"), QUAKE), undefined);
});

test("no history: unknown, no points", () => {
  const c = priceCheck(POINTS, "Solar panel", "piece", 300, { at: NOW, disasters: [] });
  assert.equal(c.level, "unknown");
  assert.equal(pricePoints(c), 0);
});

test("quotes: needed above the threshold, from 2+ suppliers with files", () => {
  assert.equal(quoteChecks(1000, 0, []).needed, false);
  assert.equal(quoteChecks(1000, 0, []).ok, true);
  const one = quoteChecks(3000, 0, [{ supplier: 0, amount: 3000, sha256: "a" }]);
  assert.equal(one.ok, false);
  const noFile = quoteChecks(3000, 0, [{ supplier: 0, amount: 3000, sha256: "a" }, { supplier: 1, amount: 3100 }]);
  assert.equal(noFile.ok, false);
  const good = quoteChecks(3000, 0, [{ supplier: 0, amount: 3000, sha256: "a" }, { supplier: 1, amount: 3100, sha256: "b" }]);
  assert.equal(good.ok, true);
  assert.equal(good.chosenIsLowest, true);
});

test("quotes: a non-lowest pick needs a written reason; the chosen quote must match the order", () => {
  const q = [{ supplier: 0, amount: 3400, sha256: "a" }, { supplier: 1, amount: 3000, sha256: "b" }, { supplier: 2, amount: 3200, sha256: "c" }];
  const bare = quoteChecks(3400, 0, q, "");
  assert.equal(bare.ok, false);
  assert.equal(bare.chosenIsLowest, false);
  assert.equal(bare.lowest, 3000);
  assert.equal(quoteChecks(3400, 0, q, "Delivers in 2 days; the cheapest needs 3 weeks.").ok, true);
  assert.equal(quoteChecks(3900, 0, q, "Delivers in 2 days; the cheapest needs 3 weeks.").ok, false);
  assert.equal(quoteChecks(3000, 2, q.slice(0, 2), "x".repeat(20)).ok, false);
});
