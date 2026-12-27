// P0-01 (zakat vs general spending) and P1-06 (refunds and the vault): regression tests.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fundTotals, giftUses, shareOut, spentFeed } from "../lib/fundAccounting.ts";
import { refundStatus, HELD_TEXT } from "../lib/refundEligibility.ts";
import { publicTotals } from "../lib/publicTotals.ts";
import { campaignReport } from "../lib/zakatReport.ts";
import { SHOWCASE_IDS } from "../lib/catalog.ts";
import type { CampaignView, DonationView, InvoiceView, CampaignExtView } from "../lib/chain.ts";

const camp = (o: Partial<CampaignView> = {}): CampaignView => ({
  id: 1, pda: "c", vault: "v", mint: "m", authority: "a", category: 0, urgent: false, title: "t", goal: 10_000,
  raised: 0, spent: 0, donationCount: 0, invoiceCount: 0, signers: [], threshold: 2, auditor: "x", zakatRaised: 0, ...o,
});
let n = 0;
const gift = (o: Partial<DonationView>): DonationView => ({ pda: "d" + n++, campaign: 1, donor: "W", amount: 0, index: n, time: 100, kind: "gift", kindId: 0, ...o });
const inv = (o: Partial<InvoiceView>): InvoiceView => ({
  pda: "i" + n++, campaign: 1, index: 0, hash: "h", payee: "p", amount: 0, description: "x", uri: "", status: "paid",
  approvals: [0, 1], audited: true, aiScore: 10, aiHeld: false, vetoedBy: null, time: 200, ...o,
});
const ext = (o: Partial<CampaignExtView> = {}): CampaignExtView => ({
  pda: "e", closed: true, closedAt: 1, deadline: 0, auditTimeout: 0, fastCap: 0, fastDailyCap: 0, fastSpentToday: 0, fastDay: 0,
  snapshot: false, refundPool: 0, refundBase: 0, refundCutoff: 0, refunded: 0, proposalCount: 0, ...o,
});

// ---------------- P0-01 ----------------

test("P0-01 A: zakat 300, general 200, general spent 150, zakat spent 0", () => {
  const f = fundTotals(camp({ raised: 500, spent: 150, zakatRaised: 300, zakatSpent: 0 }));
  assert.equal(f.zakat.spent, 0);
  assert.equal(f.zakat.left, 300);
  assert.equal(f.general.spent, 150);
  assert.equal(f.general.left, 50);
  assert.equal(f.vault, 350);
  assert.equal(f.ledger, "known");
});

test("P0-01 B: zakat 300, general 200, zakat spent 120, general spent 50", () => {
  const f = fundTotals(camp({ raised: 500, spent: 170, zakatRaised: 300, zakatSpent: 120 }));
  assert.equal(f.zakat.left, 180);
  assert.equal(f.general.left, 150);
  assert.equal(f.vault, 330);
});

test("P0-01 C: a later gift takes no share of a payout made before it", () => {
  const a = gift({ donor: "A", amount: 100, time: 100 });
  const b = gift({ donor: "B", amount: 100, time: 300 });
  const state = { campaigns: [camp({ raised: 200, spent: 80 })], donations: [a, b], invoices: [inv({ amount: 80, time: 200 })] };
  const [ua] = giftUses(state, "A");
  const [ub] = giftUses(state, "B");
  assert.equal(ua.used, 80);
  assert.equal(ua.left, 20);
  assert.equal(ub.used, 0);
  assert.equal(ub.left, 100);
  assert.deepEqual(spentFeed(state, "B"), []);
  // and a newer gift does not move the share of the past payout
  const c = gift({ donor: "C", amount: 900, time: 400 });
  const later = { ...state, campaigns: [camp({ raised: 1100, spent: 80 })], donations: [a, b, c] };
  assert.equal(giftUses(later, "A")[0].used, 80);
});

test("P0-01 D: devnet campaign 3000000006: no zakat spending is attributed (it was 86.87 before)", () => {
  const fx = JSON.parse(readFileSync(new URL("./fixtures/campaign-3000000006.json", import.meta.url), "utf8"));
  const state = { campaigns: [fx.campaign], donations: fx.donations, invoices: fx.invoices };
  const f = fundTotals(fx.campaign, fx.donations);
  assert.equal(f.raised, 475.2);
  assert.equal(f.zakat.raised, 275.2);
  assert.equal(f.general.raised, 200);
  assert.equal(f.spent, 150);
  assert.equal(f.zakat.spent, 0);
  assert.equal(f.general.spent, 150);
  const uses = giftUses(state);
  const zakat = uses.filter((u) => u.fund === "zakat");
  assert.equal(zakat.length, 3);
  assert.equal(zakat.reduce((t, u) => t + (u.used ?? NaN), 0), 0, "zakat used must be exactly 0");
  assert.equal(uses.find((u) => u.fund === "general")!.used, 150);
  // the old pro-rata formula gave the three zakat gifts 86.87 together
  const old = zakat.reduce((t, u) => t + (u.d.amount / f.raised) * 150, 0);
  assert.equal(Math.round(old * 100) / 100, 86.87);
});

test("P0-01 E: no zakat ledger read: no verified zakat spending, no estimate", () => {
  const c = camp({ raised: 500, spent: 150, zakatRaised: 300 }); // zakatSpent absent, ledger unknown
  const f = fundTotals(c);
  assert.equal(f.ledger, "unknown");
  assert.equal(f.zakat.spent, null);
  assert.equal(f.zakat.left, null);
  assert.equal(f.zakatHeld, 0);
  const z = gift({ amount: 300, kindId: 1, kind: "zakat" });
  const [u] = giftUses({ campaigns: [c], donations: [z], invoices: [inv({ amount: 150 })] });
  assert.equal(u.used, null);
  assert.match(u.reason!, /ledger/);
  // a campaign with no ledger account at all (read fine) spent nothing from zakat
  assert.equal(fundTotals({ ...c, spent: 0, zakatLedger: "none" }).zakat.spent, 0);
});

test("P0-01: a tagged invoice spends zakat first, then general; untagged only general", () => {
  const z = gift({ donor: "Z", amount: 300, kindId: 1, kind: "zakat", time: 100 });
  const g = gift({ donor: "G", amount: 200, time: 100 });
  const state = { campaigns: [camp({ raised: 500, spent: 420, zakatRaised: 300, zakatSpent: 300 })], donations: [z, g], invoices: [inv({ amount: 350, asnaf: 1, time: 200 }), inv({ amount: 70, time: 300 })] };
  const uz = giftUses(state, "Z")[0], ug = giftUses(state, "G")[0];
  assert.equal(uz.used, 300);
  assert.equal(ug.used, 120); // 50 of the tagged invoice once zakat ran out, 70 untagged
  assert.equal(ug.left, 80);
});

test("P0-01: payouts that do not match the zakat ledger get no estimate", () => {
  const z = gift({ amount: 300, kindId: 1, kind: "zakat" });
  const [u] = giftUses({ campaigns: [camp({ raised: 300, spent: 100, zakatRaised: 300, zakatSpent: 0 })], donations: [z], invoices: [inv({ amount: 100, asnaf: 2 })] });
  assert.equal(u.used, null);
});

test("P0-01: parts always add up (integer units, largest remainder)", () => {
  assert.deepEqual(shareOut(100, [1, 1, 1]), [33, 33, 34]);
  assert.equal(shareOut(1_000_001, [3, 5, 7]).reduce((a, b) => a + b, 0), 1_000_001);
});

test("P0-01: zakat report reads the ledger and keeps unknown apart from zero", () => {
  const r = campaignReport(camp({ raised: 500, spent: 150, zakatRaised: 300 }), [], [], []);
  assert.equal(r.distributed, null);
  assert.equal(r.left, null);
  const k = campaignReport(camp({ raised: 500, spent: 150, zakatRaised: 300, zakatSpent: 0 }), [], [], []);
  assert.equal(k.distributed, 0);
  assert.equal(k.left, 300);
});

// ---------------- P1-06 ----------------

const closed = (o: Partial<CampaignView> = {}, e: Partial<CampaignExtView> = {}) => camp({ donationCount: 2, ext: ext(e), ...o });

test("P1-06 A: 300 zakat, 100 general, nothing spent, closed: zakat held, general pool 100", () => {
  const c = closed({ raised: 400, spent: 0, zakatRaised: 300, zakatSpent: 0 });
  const z = gift({ amount: 300, kindId: 1, kind: "zakat", index: 0 });
  const g = gift({ amount: 100, index: 1 });
  const rz = refundStatus(c, z);
  assert.equal(rz.status, "held_for_review");
  assert.equal(rz.amount, null);
  assert.equal(rz.reason, HELD_TEXT);
  assert.deepEqual([refundStatus(c, g).status, refundStatus(c, g).amount], ["eligible", 100]);
  assert.equal(fundTotals(c).zakatHeld, 300);
});

test("P1-06 B: 300 zakat, 100 general, 100 general spent: general refund 0, zakat held 300", () => {
  const c = closed({ raised: 400, spent: 100, zakatRaised: 300, zakatSpent: 0 });
  assert.equal(refundStatus(c, gift({ amount: 100, index: 1 })).status, "not_eligible");
  assert.equal(refundStatus(c, gift({ amount: 300, kindId: 1, index: 0 })).status, "held_for_review");
  assert.equal(fundTotals(c).zakatHeld, 300);
});

test("P1-06 C: raised 200, spent 80, refunded 120: the vault is 0 everywhere", () => {
  const id = SHOWCASE_IDS[0];
  const c = closed({ id, raised: 200, spent: 80 }, { refunded: 120, snapshot: true, refundPool: 120, refundBase: 200, refundCutoff: 2 });
  assert.equal(fundTotals(c).vault, 0);
  const t = publicTotals({ campaigns: [c], donations: [], invoices: [] });
  assert.equal(t.vault, 0, "was 120 (raised - spent)");
  assert.equal(t.refunded, 120);
});

test("P1-06 D: a second refund of the same gift is not offered", () => {
  const c = closed({ raised: 100 });
  const d = gift({ amount: 100, index: 0, refund: { amount: 100, at: 5 } });
  assert.equal(refundStatus(c, d).status, "already_refunded");
});

test("P1-06 E: an active campaign offers no refund", () => {
  const c = camp({ raised: 100, ext: ext({ closed: false, deadline: 0 }) });
  assert.equal(refundStatus(c, gift({ amount: 100 })).status, "campaign_active");
  assert.equal(refundStatus(camp({ raised: 100 }), gift({ amount: 100 })).status, "campaign_active");
});

test("P1-06 F: a closed campaign with only zakat: general pool 0, zakat held", () => {
  const c = closed({ raised: 300, zakatRaised: 300, zakatSpent: 0 });
  assert.equal(refundStatus(c, gift({ amount: 300, kindId: 1, index: 0 })).status, "held_for_review");
  assert.equal(fundTotals(c).general.left, 0);
  assert.equal(fundTotals(c).zakatHeld, 300);
});

test("P1-06 G: before and after the snapshot match the program", () => {
  // before: pool = general left (capped by the vault), base = general raised
  const c = closed({ raised: 400, spent: 50, zakatRaised: 300, zakatSpent: 0, donationCount: 3 });
  const g1 = gift({ amount: 60, index: 1 }), g2 = gift({ amount: 40, index: 2 });
  assert.equal(refundStatus(c, g1).amount, 30); // 60 x 50 / 100
  assert.equal(refundStatus(c, g2).amount, 20);
  // after: the stored pool and base decide; a gift after the cutoff comes back in full
  const s = closed({ raised: 450, spent: 50, zakatRaised: 300, zakatSpent: 0, donationCount: 4 }, { snapshot: true, refundPool: 50, refundBase: 100, refundCutoff: 3, refunded: 30 });
  assert.equal(refundStatus(s, g2).amount, 20);
  assert.equal(refundStatus(s, gift({ amount: 50, index: 3 })).amount, 50);
  // zakat ledger not read before the snapshot: unknown, never a guessed amount
  assert.equal(refundStatus(closed({ raised: 400, zakatRaised: 300 }), g1).status, "unknown");
});
