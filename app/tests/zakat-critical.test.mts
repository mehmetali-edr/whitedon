// P0-02 (demo apart), P0-03 (fixed estimate across partial payments), P0-04 (prices per metal),
// P1-05 (allocation and one payment plan): regression tests.
import { test } from "node:test";
import assert from "node:assert/strict";
import { statementRows, statementTotals, unclaimedZakat } from "../lib/statement.ts";
import { lockEstimate, matchSplits, periodHistory, periodSums, FIXED_ESTIMATE } from "../lib/zakatMatch.ts";
import { queued } from "../lib/keyQueue.ts";
import { calcZakat, compareBases, readSaved, EMPTY_MANUAL } from "../lib/zakatCalc.ts";
import { personKey, ME } from "../lib/people.ts";
import { OZ, pick, quote, stateOf, usable, validPrice, withDemo, withManual, unavailable, MAX_AGE } from "../lib/metalPricing.ts";
import { allocate, autoReason, buildPlan, parseCents, planGifts, planSplits, remainingNeed } from "../lib/zakatAllocation.ts";
import { campaignPda } from "../lib/chain.ts";
import type { DonationView } from "../lib/chain.ts";
import type { ZakatReceipt, ZakatState, Hawl } from "../lib/hawl.ts";

const W = "4X2L97kVPYt2kdfrMhZEjQFkFwCFsNiASZfAyom3BvYA";
const t0 = Date.UTC(2027, 0, 10) / 1000;
const don = (pda: string, campaign: number, amount: number, kindId = 1, time = t0): DonationView => ({ pda, campaign, donor: W, amount, index: 0, time, kind: kindId === 1 ? "zakat" : "gift", kindId });
const rcp = (tx: string, campaign: number, amount: number, donation?: string, extra: Partial<ZakatReceipt> = {}): ZakatReceipt => ({
  year: 1, zakat: amount, sadaqah: 0, splits: [{ campaign, amount, kind: "zakat", ...(donation ? { donation } : {}) }], madhhab: "hanafi", tx, at: t0, niyyah: true, period: "p1", ...extra,
});

// ---------------- P0-02 ----------------

test("P0-02 A: demo payment 100, personal 0: demo report 100, personal report 0", () => {
  const demoR = rcp("dsig", 1, 100, "D1", { demo: true });
  const gifts = [don("D1", 1, 100)];
  // personal: the demo track's receipts are passed as "other" receipts, so their gift is claimed
  const personal = statementTotals(statementRows([], gifts, W, [demoR], true, {}));
  assert.equal(personal.verified, 0);
  assert.equal(personal.net, 0);
  const demo = statementTotals(statementRows([demoR], [], W, [], false, {}, "demo"));
  assert.equal(demo.verified, 100);
});

test("P0-02 B: demo 100, personal 250: each report has only its own", () => {
  const demoR = rcp("dsig", 1, 100, "D1", { demo: true });
  const mine = rcp("msig", 2, 250, "M1");
  const gifts = [don("D1", 1, 100), don("M1", 2, 250)];
  assert.equal(statementTotals(statementRows([mine], gifts, W, [demoR], true, {})).verified, 250);
  assert.equal(statementTotals(statementRows([demoR], [], W, [], false, {}, "demo")).verified, 100);
});

test("P0-02 C: demo 100 and personal 100, same campaign, wallet and day: each once, in its own report", () => {
  const demoR = rcp("dsig", 1, 100, "D1", { demo: true });
  const mine = rcp("msig", 1, 100, "M1");
  const gifts = [don("D1", 1, 100), don("M1", 1, 100)];
  const p = statementRows([mine], gifts, W, [demoR], true, {});
  assert.equal(p.length, 1);
  assert.equal(p[0].donation, "M1");
  const d = statementRows([demoR], [], W, [], false, {}, "demo");
  assert.equal(d.length, 1);
  assert.equal(d[0].donation, "D1");
});

test("P0-02 D: personal assets 20,000 and demo assets 50,000 are stored apart", () => {
  const ls = new Map<string, string>();
  const ASSETS = "whitedon-my-assets";
  ls.set(personKey(ASSETS, ME), JSON.stringify({ v: { ...EMPTY_MANUAL, cash: 20000 }, basis: "gold", chosen: true }));
  // the demo track writes its own slot ("demo"), never the person's
  ls.set(personKey(ASSETS, "demo"), JSON.stringify({ v: { ...EMPTY_MANUAL, cash: 50000 }, basis: "silver", chosen: true }));
  const me = readSaved(ls.get(personKey(ASSETS, ME)) ?? null);
  assert.equal(me.v.cash, 20000);
  assert.equal(me.basis, "gold");
  assert.notEqual(personKey(ASSETS, "demo"), personKey(ASSETS, ME));
});

test("P0-02 E: own zakat, spouse's, someone else's and demo, from one wallet, never mix", () => {
  const own = rcp("s-own", 1, 100, "OWN");
  const spouse = rcp("s-sp", 1, 200, "SP", { onBehalf: true });
  const other = rcp("s-ot", 2, 300, "OT", { onBehalf: true });
  const demo = rcp("s-demo", 1, 50, "DE", { demo: true });
  const gifts = [don("OWN", 1, 100), don("SP", 1, 200), don("OT", 2, 300), don("DE", 1, 50)];
  const me = statementTotals(statementRows([own], gifts, W, [spouse, other, demo], true, {}));
  assert.equal(me.verified, 100);
  assert.equal(statementTotals(statementRows([spouse], gifts, W, [], false)).verified, 200);
  assert.equal(statementTotals(statementRows([other], gifts, W, [], false)).verified, 300);
  assert.equal(statementTotals(statementRows([demo], [], W, [], false, {}, "demo")).verified, 50);
  assert.deepEqual(unclaimedZakat(gifts, W, [own, spouse, other, demo]), []);
});

test("P0-02 F: demo payment made, receipt save failed: not in the personal verified total", () => {
  const gifts = [don("LOST", 1, 100)];
  // the server found the transaction's memo among the remembered demo payments
  assert.equal(statementTotals(statementRows([], gifts, W, [], true, { LOST: "demo" })).verified, 0);
  // not checked (API error) or a zakat-wallet payment without a receipt: never verified
  assert.equal(statementTotals(statementRows([], gifts, W, [], true, null)).verified, 0);
  const pend = statementRows([], gifts, W, [], true, { LOST: "pending" });
  assert.equal(pend[0].status, "pending");
  assert.equal(statementTotals(pend).verified, 0);
  // a real campaign-page zakat gift still counts once checked
  assert.equal(statementTotals(statementRows([], gifts, W, [], true, { LOST: "page" })).verified, 100);
});

test("P0-02: a demo receipt kept on the personal track (older records) is shown, never counted", () => {
  const rows = statementRows([rcp("old-demo", 1, 80, "X", { demo: true })], [], W, [], false, {});
  assert.equal(rows[0].status, "demo");
  assert.equal(statementTotals(rows).verified, 0);
  assert.equal(statementTotals(rows).net, 0);
});

// ---------------- P0-03 ----------------

const hawl = (o: Partial<Hawl> = {}): Hawl => ({ madhhab: "hanafi", startedAt: t0, startTx: "p1", balance: 20000, nisab: 9000, checks: [], ...o });
const pay = (tx: string, zakat: number, o: Partial<ZakatReceipt> = {}): ZakatReceipt => ({ ...rcp(tx, 1, zakat, "d-" + tx), ...o });

test("P0-03 A: 20,000 wealth, 500 zakat, 100 then 400: the second payment is allowed, 0 left", () => {
  // first payment: the estimate is checked against the declared wealth and fixed
  assert.equal(lockEstimate(undefined, 500, 20000), 500);
  // second payment: the wallet now holds 19,900 (2.5% = 497.50); the fixed 500 still applies
  assert.equal(lockEstimate(500, 500, 19900), 500, "was refused: 'The estimate is more than 2.5% of the declared wealth.'");
  const s: ZakatState = { hawl: hawl({ estimate: 500 }), receipts: [pay("a", 100), pay("b", 400)] };
  assert.equal(periodSums(s).remaining, 0);
});

test("P0-03 B: 1,000 zakat, 100 verified, 200 declared outside: 700 left", () => {
  const s: ZakatState = { hawl: hawl({ estimate: 1000, balance: 40000 }), receipts: [pay("a", 100), pay("b", 200, { declared: true })] };
  assert.deepEqual(periodSums(s), { estimate: 1000, verified: 100, declared: 200, remaining: 700 });
});

test("P0-03 C: the same transaction processed twice is counted once", () => {
  const s: ZakatState = { hawl: hawl({ estimate: 1000, balance: 40000 }), receipts: [pay("a", 100), pay("a", 100)] };
  assert.equal(periodSums(s).remaining, 900);
});

test("P0-03 D: a fixed 500 is never silently replaced by a new estimate of 200", () => {
  assert.throws(() => lockEstimate(500, 200, 20000), (e: Error) => e.message === FIXED_ESTIMATE(500));
  // the first estimate is still checked against the declared wealth
  assert.throws(() => lockEstimate(undefined, 600, 20000), /more than 2.5%/);
  assert.equal(lockEstimate(undefined, 0, 20000), undefined);
});

test("P0-03 E: two saves at once: no receipt lost, none counted twice", async () => {
  const s: ZakatState = { hawl: hawl({ estimate: 1000, balance: 40000 }), receipts: [] };
  const save = (r: ZakatReceipt) => queued("zakat:test", async () => {
    const cur = { ...s, receipts: [...s.receipts] }; // read
    await new Promise((x) => setTimeout(x, 5)); // a slow write
    if (!cur.receipts.some((x) => x.tx === r.tx)) cur.receipts.push(r);
    s.receipts = cur.receipts; // write
  });
  await Promise.all([save(pay("a", 100)), save(pay("b", 150)), save(pay("a", 100))]);
  assert.deepEqual(s.receipts.map((r) => r.tx).sort(), ["a", "b"]);
  assert.equal(periodSums(s).remaining, 750);
});

test("P0-03 F: the wallet balance drops after paying: the remaining instalments still go through", () => {
  // 2.5% of 15,000 is 375, below the fixed 500: the fixed estimate is not checked again
  assert.equal(lockEstimate(500, 500, 15000), 500);
  assert.equal(lockEstimate(500, 0, 0), 500);
});

test("P0-03 G: opening a new period keeps the old one and what was left of it", () => {
  const old = hawl({ startTx: "p1", estimate: 500, closedAt: t0 + 400 * 86400 });
  const cur = hawl({ startTx: "p2", startedAt: t0 + 400 * 86400, estimate: 300 });
  const s: ZakatState = { hawl: cur, periods: [old], receipts: [pay("a", 100, { period: "p1" }), pay("b", 50, { period: "p2" })] };
  const h = periodHistory(s);
  assert.equal(h.length, 2);
  assert.deepEqual([h[0].period, h[0].remaining, h[0].current], ["p1", 400, false]);
  assert.deepEqual([h[1].period, h[1].remaining, h[1].current], ["p2", 250, true]);
  assert.equal(periodSums(s).remaining, 250, "a payment of one period never changes another's");
});

// ---------------- P0-04 ----------------

const now = 1_800_000_000;
const live = (perOz: number, src: "pyth" | "coingecko" = "pyth") => quote(perOz, src, now, now - 60);

test("P0-04: Pyth works: both metals live from Pyth", () => {
  const g = pick(now, live(3600), live(3500, "coingecko")), s = pick(now, live(42), null);
  assert.equal(g.source, "pyth");
  assert.equal(stateOf(s), "live");
  const c = calcZakat({ manual: { ...EMPTY_MANUAL, cash: 10000, silverG: 1000 }, goldUsdPerG: g.usdPerGram!, silverUsdPerG: s.usdPerGram!, basis: "gold", walletsReal: 0, walletsTest: 0, connectedTest: 0, includeTest: false, goldState: stateOf(g), silverState: stateOf(s) });
  assert.ok(c.complete);
  assert.equal(c.status, "due"); // $10,000 + 1,000 g silver ($1,350) is above the gold nisab (85 g)
});

test("P0-04: Pyth fails, CoinGecko works: CoinGecko, live", () => {
  const g = pick(now, null, live(3500, "coingecko"));
  assert.equal(g.source, "coingecko");
  assert.ok(usable(g));
});

test("P0-04: only gold comes back: silver is unavailable, never a fixed price labelled CoinGecko", () => {
  const g = pick(now, null, live(3500, "coingecko"));
  const s = pick(now, null, quote(undefined, "coingecko", now));
  assert.equal(s.source, "unavailable");
  assert.equal(s.usdPerGram, null);
  // the old code counted 1,000 g of silver at $42/oz and showed $33.75 zakat with no review
  const c = calcZakat({ manual: { ...EMPTY_MANUAL, silverG: 1000, cash: 0 }, goldUsdPerG: g.usdPerGram!, silverUsdPerG: s.usdPerGram ?? 0, basis: "silver", walletsReal: 0, walletsTest: 0, connectedTest: 0, includeTest: false, goldState: stateOf(g), silverState: stateOf(s) });
  assert.equal(c.due, 0);
  assert.equal(c.status, "unknown");
  assert.ok(c.nisabReview);
  assert.deepEqual(c.missing, ["silver"]);
  assert.equal(c.complete, false);
  assert.notEqual(c.due, 3375);
});

test("P0-04: only silver comes back: gold unavailable, silver still used", () => {
  const g = pick(now, quote(null, "pyth", now)), s = pick(now, live(42));
  const c = calcZakat({ manual: { ...EMPTY_MANUAL, cash: 20000 }, goldUsdPerG: 0, silverUsdPerG: s.usdPerGram!, basis: "silver", walletsReal: 0, walletsTest: 0, connectedTest: 0, includeTest: false, goldState: stateOf(g), silverState: stateOf(s) });
  assert.equal(c.status, "due", "silver nisab chosen and no gold owned: a final figure");
  assert.ok(c.complete);
  const cg = calcZakat({ manual: { ...EMPTY_MANUAL, cash: 20000 }, goldUsdPerG: 0, silverUsdPerG: s.usdPerGram!, basis: "gold", walletsReal: 0, walletsTest: 0, connectedTest: 0, includeTest: false, goldState: stateOf(g), silverState: stateOf(s) });
  assert.equal(cg.status, "unknown", "gold nisab chosen without a gold price: no answer, never 'no zakat due'");
});

test("P0-04: both fail: unavailable, no result, not payable", () => {
  const g = pick(now, null, null), s = pick(now, null, null);
  assert.equal(stateOf(g), "unavailable");
  const c = calcZakat({ manual: { ...EMPTY_MANUAL, cash: 100000 }, goldUsdPerG: 0, silverUsdPerG: 0, basis: "gold", walletsReal: 0, walletsTest: 0, connectedTest: 0, includeTest: false, goldState: stateOf(g), silverState: stateOf(s) });
  assert.equal(c.status, "unknown");
  assert.equal(c.complete, false);
});

test("P0-04: invalid and negative prices are refused", () => {
  for (const x of [null, undefined, NaN, Infinity, -5, 0, "abc", "", true]) assert.equal(validPrice(x), null, String(x));
  assert.equal(quote(-3600, "pyth", now).source, "unavailable");
  assert.equal(quote(Infinity, "coingecko", now).usdPerGram, null);
  assert.equal(validPrice("3600.5"), 3600.5);
});

test("P0-04: an old price is stale: shown, never final", () => {
  const old = quote(3600, "pyth", now, now - MAX_AGE.pyth - 10);
  assert.equal(stateOf(old), "stale");
  assert.equal(usable(old), false);
  assert.equal(pick(now, old, live(3500, "coingecko")).source, "coingecko", "a live price beats a stale one");
  const c = calcZakat({ manual: { ...EMPTY_MANUAL, cash: 20000 }, goldUsdPerG: old.usdPerGram!, silverUsdPerG: 1, basis: "gold", walletsReal: 0, walletsTest: 0, connectedTest: 0, includeTest: false, goldState: stateOf(old), silverState: "live" });
  assert.equal(c.status, "unknown");
});

test("P0-04: a manual price is labelled manual and used only without a live one", () => {
  const down = unavailable(now);
  const m = withManual(down, 110, now)!;
  assert.equal(stateOf(m), "manual");
  assert.equal(m.usdPerGram, 110);
  assert.equal(withManual(live(3600), 110, now)!.source, "pyth", "a live price wins");
  assert.equal(stateOf(withManual(down, -1, now)), "unavailable");
  const c = calcZakat({ manual: { ...EMPTY_MANUAL, cash: 20000 }, goldUsdPerG: 110, silverUsdPerG: 0, basis: "gold", walletsReal: 0, walletsTest: 0, connectedTest: 0, includeTest: false, goldState: "manual", silverState: "unavailable" });
  assert.equal(c.status, "due");
});

test("P0-04: demo prices only in demo, labelled demo", () => {
  const d = withDemo(unavailable(now), "silver", now)!;
  assert.equal(stateOf(d), "demo");
  assert.ok(Math.abs(d.usdPerGram! - 42 / OZ) < 1e-9);
  // the personal track never calls withDemo: a missing price stays missing
  assert.equal(stateOf(withManual(unavailable(now), undefined, now)), "unavailable");
});

test("P0-04: gold nisab chosen, silver price missing: gold result stands, silver holdings need review", () => {
  const c = calcZakat({ manual: { ...EMPTY_MANUAL, cash: 20000, silverG: 500 }, goldUsdPerG: 116, silverUsdPerG: 0, basis: "gold", walletsReal: 0, walletsTest: 0, connectedTest: 0, includeTest: false, goldState: "live", silverState: "unavailable" });
  assert.equal(c.nisabReview, false);
  assert.equal(c.status, "at-least");
  assert.deepEqual(c.missing, ["silver"]);
  assert.equal(c.review[0].key, "silver");
  // without silver holdings the gold result is final
  const c2 = calcZakat({ manual: { ...EMPTY_MANUAL, cash: 20000 }, goldUsdPerG: 116, silverUsdPerG: 0, basis: "gold", walletsReal: 0, walletsTest: 0, connectedTest: 0, includeTest: false, goldState: "live", silverState: "unavailable" });
  assert.equal(c2.status, "due");
});

test("P0-04: silver nisab chosen, silver price missing: no nisab, no result", () => {
  const c = calcZakat({ manual: { ...EMPTY_MANUAL, cash: 20000 }, goldUsdPerG: 116, silverUsdPerG: 0, basis: "silver", walletsReal: 0, walletsTest: 0, connectedTest: 0, includeTest: false, goldState: "live", silverState: "unavailable" });
  assert.equal(c.nisab, 0);
  assert.equal(c.status, "unknown");
  assert.equal(compareBases({ manual: { ...EMPTY_MANUAL, cash: 20000 }, goldUsdPerG: 116, silverUsdPerG: 0, walletsReal: 0, walletsTest: 0, connectedTest: 0, includeTest: false, goldState: "live", silverState: "unavailable" }).find((x) => x.basis === "silver")!.status, "unknown");
});

test("P0-04: gold and silver owned, one price missing: the other metal is still counted", () => {
  const c = calcZakat({ manual: { ...EMPTY_MANUAL, goldG: 100, silverG: 1000 }, goldUsdPerG: 116, silverUsdPerG: 0, basis: "gold", walletsReal: 0, walletsTest: 0, connectedTest: 0, includeTest: false, goldState: "live", silverState: "unavailable" });
  assert.equal(c.rows.find((r) => r.key === "gold")!.cents, 1_160_000);
  assert.equal(c.rows.find((r) => r.key === "silver"), undefined);
  assert.equal(c.complete, false);
  assert.equal(c.status, "at-least");
  // nisab options kept: 85 g, 80.18 g, 595 g
  assert.deepEqual(compareBases({ manual: EMPTY_MANUAL, goldUsdPerG: 100, silverUsdPerG: 1, walletsReal: 0, walletsTest: 0, connectedTest: 0, includeTest: false }).map((x) => x.grams), [85, 80.18, 595]);
});

// ---------------- P1-05 ----------------

const T = "tUSD-mint", C = "USDC-mint";
const cand = (o: object) => ({ id: 1, mint: T, goal: 1000, raised: 0, open: true, zakatCategory: true, verifiedOrg: true, reviewed: true, sample: false, ...o });

test("P1-05: a campaign at or past its goal gets nothing", () => {
  assert.equal(remainingNeed(1000, 1000), 0);
  assert.equal(remainingNeed(1000, 1200), 0, "was Math.max(1, goal - raised) = 1");
  assert.equal(autoReason(cand({ raised: 1000 }), false), "goal reached");
  assert.equal(autoReason(cand({ raised: 1500 }), false), "goal reached");
  const a = allocate(10000, [{ id: 1, need: 0, mint: T }, { id: 2, need: 50000, mint: T }], {});
  assert.deepEqual(a.lines.map((l) => l.cents), [0, 10000]);
});

test("P1-05: closed, unverified, unreviewed and non-zakat campaigns stay out; samples only in demo", () => {
  assert.match(autoReason(cand({ open: false }), false)!, /closed/);
  assert.match(autoReason(cand({ verifiedOrg: false }), false)!, /verified/);
  assert.match(autoReason(cand({ zakatCategory: false }), false)!, /zakat/);
  assert.match(autoReason(cand({ reviewed: false }), false)!, /review/);
  assert.match(autoReason(cand({ reviewed: false, sample: true }), false)!, /only suggested in demo/);
  assert.equal(autoReason(cand({ reviewed: false, sample: true }), true), null);
});

test("P1-05: USDC-only, tUSD-only and mixed: each token counted on its own, no token the wallet lacks", () => {
  const cs = [{ id: 1, need: 50000, mint: T }, { id: 2, need: 50000, mint: C }];
  assert.deepEqual(allocate(10000, cs, {}, new Set([C])).lines.map((l) => l.cents), [0, 10000], "USDC only");
  assert.deepEqual(allocate(10000, cs, {}, new Set([T])).lines.map((l) => l.cents), [10000, 0], "tUSD only");
  assert.deepEqual(allocate(10000, cs, {}, new Set([T, C])).lines.map((l) => l.cents), [5000, 5000], "mixed: USDC campaigns are no longer weighted 0");
  const plan = buildPlan({ zakat: [{ campaign: 1, cents: 5000, mint: T }, { campaign: 2, cents: 5000, mint: C }], remaining: 10000, balances: { [T]: 6000, [C]: 4000 } });
  assert.deepEqual(plan.perMint, { [T]: 5000, [C]: 5000 });
  assert.equal(plan.shortfalls.length, 1);
  assert.equal(plan.shortfalls[0].mint, C);
  assert.ok(plan.errors.length);
});

test("P1-05: a typed amount stays and the rest is shared again (100: A 50 B 30 C 20, A -> 70)", () => {
  const cs = [{ id: 1, need: 5000, mint: T }, { id: 2, need: 3000, mint: T }, { id: 3, need: 2000, mint: T }];
  assert.deepEqual(allocate(10000, cs, {}).lines.map((l) => l.cents), [5000, 3000, 2000]);
  const a = allocate(10000, cs, { 1: 7000 });
  assert.equal(a.lines[0].cents, 7000);
  assert.equal(a.lines[1].cents + a.lines[2].cents, 3000);
  // the old bug: left 100, A = 100, B typed 100 -> 200 paid
  const b = allocate(10000, [{ id: 1, need: 50000, mint: T }, { id: 2, need: 50000, mint: T }], { 2: 10000 });
  assert.deepEqual(b.lines.map((l) => l.cents), [0, 10000]);
  assert.equal(b.lines.reduce((t, l) => t + l.cents, 0), 10000);
});

test("P1-05: insufficient balance blocks the payment", () => {
  const plan = buildPlan({ zakat: [{ campaign: 1, cents: 10000, mint: T }], remaining: 10000, balances: { [T]: 9999 } });
  assert.ok(plan.errors.some((e) => /holds \$99.99/.test(e)));
  assert.ok(buildPlan({ zakat: [{ campaign: 1, cents: 10000, mint: T }], remaining: 10000, balances: { [T]: null } }).errors.length, "an unread balance is not 0 and not enough");
});

test("P1-05: needs smaller than the zakat left: the rest is shown, not forced", () => {
  const a = allocate(10000, [{ id: 1, need: 3000, mint: T }, { id: 2, need: 2000, mint: T }], {});
  assert.deepEqual(a.lines.map((l) => l.cents), [3000, 2000]);
  assert.equal(a.undistributed, 5000);
});

test("P1-05: 100.00 over three campaigns is 33.33 / 33.33 / 33.34", () => {
  const a = allocate(10000, [1, 2, 3].map((id) => ({ id, need: 50000, mint: T })), {});
  assert.deepEqual(a.lines.map((l) => l.cents), [3333, 3333, 3334]);
});

test("P1-05: paying more than is left needs its own confirmation; it never turns into sadaqah", () => {
  const p = buildPlan({ zakat: [{ campaign: 1, cents: 12000, mint: T }], remaining: 10000, balances: { [T]: 50000 } });
  assert.equal(p.overpay, 2000);
  assert.ok(p.errors.some((e) => /more zakat than is left/.test(e)));
  const ok = buildPlan({ zakat: [{ campaign: 1, cents: 12000, mint: T }], remaining: 10000, balances: { [T]: 50000 }, overpayConfirmed: true });
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.totalZakat, 12000);
  assert.equal(ok.totalSadaqah, 0);
  assert.equal(ok.remainingAfter, 0);
});

test("P1-05: negative, zero and bad decimals", () => {
  assert.equal(parseCents("-5"), null);
  assert.equal(parseCents("1.234"), null);
  assert.equal(parseCents("abc"), null);
  assert.equal(parseCents("0"), 0);
  assert.equal(parseCents(""), 0);
  assert.equal(parseCents("33.33"), 3333);
  assert.equal(parseCents(0.1 + 0.2), null, "a float artefact is not silently rounded");
  assert.ok(buildPlan({ zakat: [{ campaign: 1, cents: 0, mint: T }], remaining: 100, balances: { [T]: 100 } }).errors.some((e) => /at least one zakat/.test(e)));
});

test("P1-05: sadaqah with no campaign is refused (the button showed 125, the transaction held 100)", () => {
  const p = buildPlan({ zakat: [{ campaign: 1, cents: 10000, mint: T }], sadaqah: { campaign: 0, cents: 2500 }, remaining: 10000, balances: { [T]: 50000 } });
  assert.ok(p.errors.some((e) => /campaign for the sadaqah/.test(e)));
  assert.equal(p.total, 10000, "nothing is shown that will not be sent");
});

test("P1-05: zakat and sadaqah in different tokens: per-token totals, and both token accounts kept", () => {
  const p = buildPlan({ zakat: [{ campaign: 1, cents: 10000, mint: T }], sadaqah: { campaign: 9, cents: 2500, mint: C }, remaining: 10000, balances: { [T]: 10000, [C]: 2500 } });
  assert.deepEqual(p.errors, []);
  assert.deepEqual(p.perMint, { [T]: 10000, [C]: 2500 });
  assert.deepEqual(planGifts(p), [{ campaignId: 1, amount: 100, kind: 1 }, { campaignId: 9, amount: 25, kind: 0 }]);
});

test("P1-05: more campaigns than one transaction holds is refused, never cut silently", () => {
  const zakat = Array.from({ length: 9 }, (_, i) => ({ campaign: i + 1, cents: 100, mint: T }));
  const p = buildPlan({ zakat, remaining: 900, balances: { [T]: 900 } });
  assert.ok(p.errors.some((e) => /at most 8 campaigns/.test(e)));
});

test("P1-05: button amount = transaction amount = signed record = receipt check", () => {
  const p = buildPlan({ zakat: [{ campaign: 3000000006, cents: 3333, mint: T }, { campaign: 3000000007, cents: 6667, mint: T }], sadaqah: { campaign: 3000000002, cents: 500, mint: T }, remaining: 10000, balances: { [T]: 20000 } });
  const button = p.total / 100;
  const tx = planGifts(p).reduce((t, g) => t + Math.round(g.amount * 100), 0) / 100;
  const record = planSplits(p);
  assert.equal(button, 105);
  assert.equal(tx, 105);
  assert.equal(record.reduce((t, s) => t + Math.round(s.amount * 100), 0) / 100, 105);
  // the receipt check finds each split's donation in the transaction, and nothing else
  const recs = planGifts(p).map((g, i) => ({ pda: "D" + i, campaign: campaignPda(g.campaignId).toBase58(), donor: W, units: BigInt(Math.round(g.amount * 1e6)), kind: g.kind }));
  const matched = matchSplits(record, recs, W, () => T);
  assert.deepEqual(matched.map((m) => m.donation), ["D0", "D1", "D2"]);
  // a zakat gift in the transaction that the record leaves out is refused (kept for review)
  assert.throws(() => matchSplits(record.slice(1), recs, W, () => T), /not in the signed record|no zakat donation/);
});
