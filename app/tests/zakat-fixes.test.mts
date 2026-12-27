// Regression tests for the zakat fixes: one calculation on both screens, exact payment matching,
// partial payments per period, shared wallets checked for everyone at once.
import { test } from "node:test";
import assert from "node:assert/strict";
import { calcZakat, readSaved, remainingOf, EMPTY_MANUAL } from "../lib/zakatCalc.ts";
import { statementRows, statementTotals } from "../lib/statement.ts";
import { matchSplits } from "../lib/zakatMatch.ts";
import { campaignPda } from "../lib/chain.ts";
import { sharedConflicts } from "../lib/people.ts";

const G = 116, S = 1.5; // $/g
const W = "4X2L97kVPYt2kdfrMhZEjQFkFwCFsNiASZfAyom3BvYA";

test("1. $15,000 cash + $5,000 wallet: both screens show $20,000 and $500, never $625", () => {
  // what the calculator saves for the person, and what the zakat wallet reads back (no URL)
  const stored = JSON.stringify({ v: { ...EMPTY_MANUAL, cash: 15000 }, basis: "gold" });
  const wallets = { walletsReal: 5000, walletsTest: 0, connectedTest: 0, includeTest: false };
  const calculator = calcZakat({ manual: readSaved(stored).v, goldUsdPerG: G, silverUsdPerG: S, basis: "gold", ...wallets });
  const zakatWallet = calcZakat({ manual: readSaved(stored).v, goldUsdPerG: G, silverUsdPerG: S, basis: readSaved(stored).basis, ...wallets });
  for (const c of [calculator, zakatWallet]) {
    assert.equal(c.assets, 2_000_000, "assets in cents");
    assert.ok(c.above);
    assert.equal(c.due, 50_000, "$500 in cents");
    assert.notEqual(c.due, 62_500);
  }
});

test("1. test money is not wealth unless turned on; amounts in cents", () => {
  const base = { manual: { ...EMPTY_MANUAL, cash: 10000.1 }, goldUsdPerG: G, silverUsdPerG: S, basis: "gold" as const, walletsReal: 0, walletsTest: 3000, connectedTest: 500 };
  assert.equal(calcZakat({ ...base, includeTest: false }).assets, 1_000_010);
  assert.equal(calcZakat({ ...base, includeTest: true }).assets, 1_350_010);
  assert.equal(calcZakat({ ...base, includeTest: false }).due, Math.floor((1_000_010 * 25) / 1000));
});

const d = (pda: string, campaign: number, amount: number, time: number, kindId: number) => ({ pda, campaign, donor: W, amount, index: 0, time, kind: (kindId === 1 ? "zakat" : "gift") as "zakat" | "gift", kindId });
const t0 = Date.UTC(2027, 0, 10) / 1000;
const rec = (tx: string, campaign: number, amount: number, donation?: string, at = t0) => ({ year: 1, zakat: amount, sadaqah: 0, splits: [{ campaign, amount, kind: "zakat" as const, ...(donation ? { donation } : {}) }], madhhab: "hanafi" as const, tx, at, niyyah: true as const, period: "p1" });

test("2. $100 zakat + $100 general gift to the same campaign a minute apart: zakat total stays $100", () => {
  for (const order of [0, 1]) {
    const zakat = d("Z", 1, 100, t0 + (order ? 60 : 0), 1), gift = d("G", 1, 100, t0 + (order ? 0 : 60), 0);
    const donations = order ? [gift, zakat] : [zakat, gift];
    // through the zakat wallet: the receipt names its donation record
    const viaWallet = statementTotals(statementRows([rec("sig1", 1, 100, "Z", zakat.time)], donations, W));
    assert.equal(viaWallet.verified, 100);
    // given on the campaign page: only the kind-1 record is zakat (once the server checked its
    // transaction carried no zakat-wallet memo: P0-02; unchecked it is held for review)
    assert.equal(statementTotals(statementRows([], donations, W, [], true, { Z: "page" })).verified, 100);
    assert.equal(statementTotals(statementRows([], donations, W)).verified, 0);
  }
});

test("2. saving the same receipt twice gives one payment", () => {
  const z = d("Z", 1, 100, t0, 1);
  const r = rec("sig1", 1, 100, "Z");
  const rows = statementRows([r, r], [z], W);
  assert.equal(rows.length, 1);
  assert.equal(statementTotals(rows).verified, 100);
});

test("2. older receipts without ids are 'needs review', apart from the verified total", () => {
  const z = d("Z", 1, 100, t0, 1);
  const rows = statementRows([rec("old", 1, 100)], [z], W);
  const tot = statementTotals(rows);
  assert.equal(tot.verified, 0);
  assert.equal(tot.review, 200, "the old receipt row and the gift it may cover are both held for review");
});

test("2. receipt splits are reconciled with the transaction's donation records exactly", () => {
  const c1 = campaignPda(1).toBase58();
  const recs = [
    { pda: "GIFT", campaign: c1, donor: W, units: BigInt(100_000_000), kind: 0 },
    { pda: "ZAK", campaign: c1, donor: W, units: BigInt(100_000_000), kind: 1 },
  ];
  const out = matchSplits([{ campaign: 1, amount: 100, kind: "zakat" }], recs, W, () => "MINT");
  assert.equal(out[0].donation, "ZAK", "the general gift is never taken as zakat");
  assert.equal(out[0].mint, "MINT");
  assert.throws(() => matchSplits([{ campaign: 1, amount: 100.01, kind: "zakat" }], recs, W, () => undefined), /no zakat donation/);
  assert.throws(() => matchSplits([{ campaign: 1, amount: 100, kind: "zakat" }], recs, "someone-else", () => undefined));
  assert.throws(() => matchSplits([{ campaign: 1, amount: 100, kind: "zakat" }, { campaign: 1, amount: 100, kind: "zakat" }], recs, W, () => undefined), "one record is used once");
});

test("2. refunds stay visible and come out of the net total", () => {
  const z = { ...d("Z", 1, 100, t0, 1), refund: { amount: 40, at: t0 + 100 } };
  const tot = statementTotals(statementRows([rec("s", 1, 100, "Z")], [z], W));
  assert.equal(tot.verified, 100);
  assert.equal(tot.refunded, 40);
  assert.equal(tot.net, 60);
});

test("3. $1,000 estimate, $100 paid: $900 left; processing it again changes nothing", () => {
  assert.equal(remainingOf(100_000, 10_000), 90_000);
  assert.equal(remainingOf(100_000, 120_000), 0);
});

test("3. a $5,000 wallet whose rest is given to two people is a conflict", () => {
  const two = sharedConflicts([{ wallet: "sol:A", value: 5000, owners: [{ person: "me" }, { person: "grandma" }] }]);
  assert.equal(two.length, 1);
  assert.equal(two[0].reason, "two-rest");
  assert.equal(sharedConflicts([{ wallet: "sol:A", value: 5000, owners: [{ person: "me" }, { person: "grandma", share: 2000 }] }]).length, 0);
  assert.equal(sharedConflicts([{ wallet: "sol:A", value: 5000, owners: [{ person: "me", share: 3000 }, { person: "grandma", share: 3000 }] }])[0].reason, "over");
  assert.equal(sharedConflicts([{ wallet: "sol:A", value: 5000, owners: [{ person: "me" }] }]).length, 0);
});

test("3. period sums: estimate, verified and declared payments, what is left; a re-saved receipt counts once", async () => {
  const { periodSums } = await import("../lib/zakatMatch.ts");
  const hawl = { madhhab: "hanafi" as const, startedAt: t0, startTx: "p1", balance: 40000, nisab: 9000, checks: [], estimate: 1000 };
  const pay = rec("sig1", 1, 100, "Z");
  const s = { hawl, receipts: [pay] };
  assert.deepEqual(periodSums(s), { estimate: 1000, verified: 100, declared: 0, remaining: 900 });
  const declared = { ...rec("sig2", 0, 50), declared: true as const };
  assert.equal(periodSums({ hawl, receipts: [pay, declared] }).remaining, 850);
  // a receipt of another period does not count here
  assert.equal(periodSums({ hawl, receipts: [{ ...pay, tx: "x", period: "p0" }] }).remaining, 1000);
});

test("3. the same payment processed twice does not change what is left", async () => {
  const { periodSums } = await import("../lib/zakatMatch.ts");
  const hawl = { madhhab: "hanafi" as const, startedAt: t0, startTx: "p1", balance: 40000, nisab: 9000, checks: [], estimate: 1000 };
  const pay = rec("sig1", 1, 100, "Z");
  assert.equal(periodSums({ hawl, receipts: [pay, pay] }).remaining, 900);
});
