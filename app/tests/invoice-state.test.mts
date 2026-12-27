// Payout and delivery are separate states; the fund split and the close rule (lib/invoiceState, lib/chain).
import { test } from "node:test";
import assert from "node:assert/strict";
import { deliverySteps, payoutState } from "../lib/invoiceState.ts";
import { fundOf } from "../lib/chain.ts";

const now = Math.floor(Date.now() / 1000);
const camp = (x: object = {}) => ({ id: 1, pda: "C", vault: "V", mint: "M", authority: "A", category: 0, urgent: false, title: "", goal: 1000, raised: 400, spent: 100, donationCount: 2, invoiceCount: 1, signers: ["s0", "s1"], threshold: 2, auditor: "AU", zakatRaised: 300, ...x }) as never;
const inv = (x: object = {}) => ({ pda: "I", campaign: 1, index: 0, hash: "", payee: "P", amount: 50, description: "", uri: "", status: "pending", approvals: [] as number[], audited: true, aiScore: 5, aiHeld: false, vetoedBy: null, time: now, ...x }) as never;

test("a fully approved invoice is 'ready: waiting for the payout', apart from paid", () => {
  assert.equal(payoutState(camp(), inv({ approvals: [0] })), "approvals");
  assert.equal(payoutState(camp(), inv({ approvals: [0, 1] })), "ready");
  assert.equal(payoutState(camp(), inv({ approvals: [0, 1], status: "paid" })), "paid");
  assert.equal(payoutState(camp(), inv({ audited: false })), "audit");
  assert.equal(payoutState(camp({ ext: { closed: true, deadline: 0 } }), inv({ approvals: [0, 1] })), "ended");
  // a held invoice needs every signer (2 of 2 here); a 3-signer campaign needs 3
  assert.equal(payoutState(camp({ signers: ["a", "b", "c"] }), inv({ approvals: [0, 1], aiHeld: true })), "approvals");
});

test("payment, delivery claim, partial delivery, recipient confirmation and assessment are separate", () => {
  const paidOnly = deliverySteps(inv({ status: "paid" }));
  assert.deepEqual(paidOnly.map((s) => s.state), ["done", "open", "open", "none", "none"]);
  const partial = deliverySteps(inv({ status: "paid", asnaf: 2, deliveries: [{ pda: "D", invoice: "I", witness: "W", photo: "", count: 3, condition: "partial", at: now }], receipts: [{ pda: "R", invoice: "I", asnaf: 2, byCode: true, confirmed: true, issuer: "W", at: now }] }));
  assert.deepEqual(partial.map((s) => s.state), ["done", "done", "warn", "done", "done"]);
  assert.match(partial[4].detail, /charity's own assessment/);
  const byWallet = deliverySteps(inv({ status: "paid", receipts: [{ pda: "R", invoice: "I", asnaf: 0, byCode: false, confirmed: true, issuer: "X", at: now }] }));
  assert.match(byWallet[3].detail, /public on Solana/);
});

test("300 zakat + 100 general, 100 general spent: the vault's 300 shows as zakat; after close it is held", () => {
  const open = fundOf(camp({ zakatSpent: 0 }));
  assert.deepEqual([open.vault, open.zakat, open.general, open.zakatHeld], [300, 300, 0, 0]);
  const closed = fundOf(camp({ zakatSpent: 0, ext: { closed: true, deadline: 0, refunded: 0 } }));
  assert.equal(closed.zakatHeld, 300);
  // refunds come out of the vault shown
  assert.equal(fundOf(camp({ zakatRaised: 0, ext: { closed: true, deadline: 0, refunded: 120 } })).vault, 180);
});
