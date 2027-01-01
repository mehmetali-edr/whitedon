// R03 live: the settlement partner's test gifts never move the headline numbers, donors or progress,
// while the vault arithmetic still adds up (lib/simGifts, one helper for every screen).
import test from "node:test";
import assert from "node:assert/strict";
import { chainOf, partnerAddresses, splitSimulated } from "../lib/simGifts.ts";
import { fundTotals } from "../lib/fundAccounting.ts";
import { publicTotals } from "../lib/publicTotals.ts";
import { remainingNeed } from "../lib/zakatAllocation.ts";
import { refundStatus } from "../lib/refundEligibility.ts";
import { SHOWCASE_IDS } from "../lib/catalog.ts";

const P = "6d8CL31Jr75AVK1W7LrnYjKU3r994Bw63WhJx6V2vWkq", OLD = "OLDpartner1111111111111111111111111111111111";
const ID = SHOWCASE_IDS[0];
const camp = (over = {}) => ({ id: ID, pda: "c", vault: "v", mint: "m", authority: "a", category: 5, urgent: false, title: "T", goal: 1000, raised: 700, spent: 100, donationCount: 5, invoiceCount: 1, signers: [], threshold: 2, auditor: "x", zakatRaised: 600, zakatLedger: "none" as const, ...over });
const don = (donor: string, amount: number, kindId = 1, index = 0) => ({ pda: donor + index, campaign: ID, donor, amount, index, time: index, kind: kindId === 1 ? "zakat" as const : "gift" as const, kindId });
const chain = () => ({
  campaigns: [camp()],
  // real: 100 + 200 + 100 (gift) ; partner: 272.294077 + 27.705923 = 300 (both zakat) → raised on chain 700
  donations: [don("alice", 100, 1, 0), don("bob", 200, 1, 1), don("carol", 100, 0, 2), don(P, 272.294077, 1, 3), don(OLD, 27.705923, 1, 4)],
});

test("partner addresses: the current one and earlier ones, once each", () => {
  assert.deepEqual(partnerAddresses({ NEXT_PUBLIC_SETTLEMENT_PARTNER: P, NEXT_PUBLIC_SETTLEMENT_PARTNERS: `${OLD}, ${P}` }), [P, OLD]);
  assert.deepEqual(partnerAddresses({}), []);
});

test("the partner's gifts leave raised, zakat raised, donation count and the donation list", () => {
  const s = splitSimulated(chain(), [P, OLD]);
  const c = s.campaigns[0];
  assert.equal(c.raised, 400);
  assert.equal(c.zakatRaised, 300);
  assert.equal(c.donationCount, 3);
  assert.deepEqual(c.sim, { raised: 300, zakat: 300, count: 2 });
  assert.deepEqual(s.donations.map((d) => d.donor), ["alice", "bob", "carol"]);
  assert.equal(s.simDonations.length, 2);
  assert.equal(splitSimulated(s, [P, OLD]), s, "splitting twice changes nothing");
  assert.deepEqual(chainOf(c), { ...camp(), sim: undefined }, "the chain's own figures come back exactly");
  const none = splitSimulated(chain(), []);
  assert.equal(none.campaigns[0].raised, 700, "no partner configured: nothing is hidden");
});

test("before/after: a simulated gift does not move the headline numbers, and the vault adds up", () => {
  const before = splitSimulated({ campaigns: [camp({ raised: 400, zakatRaised: 300, donationCount: 3 })], donations: chain().donations.slice(0, 3) }, [P, OLD]);
  const after = splitSimulated(chain(), [P, OLD]);
  const b = publicTotals({ ...before, invoices: [] }), a = publicTotals({ ...after, invoices: [] });
  assert.equal(a.raised, b.raised);
  assert.equal(a.donors, b.donors);
  assert.equal(a.zakat, b.zakat);
  assert.equal(a.donations.length, b.donations.length);
  assert.equal(b.simulated, 0);
  assert.equal(a.simulated, 300);
  assert.equal(a.vault, b.vault + 300, "the vault on chain does hold the test tokens");
  const f = fundTotals(after.campaigns[0], after.donations);
  assert.equal(f.raised + f.simulated - f.spent - f.refunded, f.vault, "raised + card payments (test) - paid - refunded = vault");
  assert.equal(f.zakat.raised, 300);
  assert.equal(f.mismatch, false);
});

test("remaining need and progress use the real gifts only: test gifts cannot fill a campaign", () => {
  const c = splitSimulated({ campaigns: [camp({ raised: 1000, zakatRaised: 1000, donationCount: 2 })], donations: [don("alice", 100), don(P, 900, 1, 1)] }, [P]).campaigns[0];
  assert.equal(c.raised, 100);
  assert.equal(remainingNeed(c.goal, c.raised), 90000, "$900 still open for real givers, though the chain says $1,000 raised");
});

test("refunds and the donation index use the chain's figures", () => {
  const c = splitSimulated(chain(), [P, OLD]).campaigns[0];
  const ended = { ...c, ext: { closed: true, closedAt: 1, deadline: 0, auditTimeout: 0, fastCap: 0, fastDailyCap: 0, fastSpentToday: 0, fastDay: 0, snapshot: false, refundPool: 0, refundBase: 0, refundCutoff: 0, refunded: 0, proposalCount: 0 } };
  const r = refundStatus(ended, { amount: 100, index: 2, kindId: 0 });
  // general raised on chain = 700 - 600 = 100; carol gave all of it; general spent = 100 - 0 (no ledger) ...
  assert.ok(r.status !== "campaign_active");
  assert.equal(chainOf(ended).donationCount, 5, "the on-chain index space includes the partner's gifts");
});

test("daily limits: 3 per browser, per network, a site total, each payment counted once", async () => {
  const { reserve, limitsFrom, DEFAULT_LIMITS } = await import("../lib/settlement/limits.ts");
  const NOW = 1_800_000_000, l = DEFAULT_LIMITS;
  let use = null as Parameters<typeof reserve>[0];
  const go = (key: string, browser = "b1", ip = "i1", fils = 100_000, now = NOW) => { const r = reserve(use, { key, browser, ip, fils, now }, l); use = r.use; return r.problem; };
  assert.equal(go("q1"), null); assert.equal(go("q2"), null); assert.equal(go("q3"), null);
  assert.equal(go("q3"), null, "the same payment again is not counted twice");
  assert.equal(use!.byBrowser.b1, 3);
  assert.match(go("q4")!, /This browser has sent 3/);
  assert.equal(go("q4", "b2"), null); assert.equal(go("q5", "b3"), null); assert.equal(go("q6", "b4"), null);
  assert.match(go("q7", "b5")!, /network/);
  assert.match(go("q8", "b9", "i9", 1_500_000)!, /total .*AED 20,000.*AED 14,000 is left/);
  assert.equal(go("q9", "b9", "i9", 1_400_000), null, "exactly up to the total is allowed");
  assert.match(go("q10", "b8", "i8", 1)!, /total/);
  assert.equal(go("q11", "b1", "i1", 100_000, NOW + 86_400), null, "a new day starts fresh");
  assert.equal(limitsFrom({ GUEST_SETTLEMENT_DAILY_AED: "5000" }).siteFils, 500_000);
  assert.equal(limitsFrom({ GUEST_SETTLEMENT_DAILY_AED: "abc" }).siteFils, 2_000_000);
  for (const p of [go("x1", "b1", "i1", 1, NOW + 86_400 * 2)]) assert.ok(!p || !/simulat/i.test(p));
});
