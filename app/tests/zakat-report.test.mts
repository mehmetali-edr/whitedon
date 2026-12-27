// The charity's zakat books (lib/zakatReport).
import { test } from "node:test";
import assert from "node:assert/strict";
import { campaignReport, workList, zakatCsv, type Dispute, type Review } from "../lib/zakatReport.ts";

const now = Math.floor(Date.now() / 1000);
const camp = { id: 7, pda: "C", vault: "V", mint: "M", authority: "A", category: 5, urgent: false, title: "", goal: 1000, raised: 400, spent: 150, donationCount: 2, invoiceCount: 3, signers: ["s0", "s1"], threshold: 2, auditor: "AU", zakatRaised: 300, zakatSpent: 150 } as never;
const base = { campaign: 7, index: 0, hash: "h", payee: "P", description: "", uri: "", approvals: [] as number[], audited: true, aiScore: 5, aiHeld: false, vetoedBy: null, time: now };
const invs = [
  { ...base, pda: "I1", amount: 100, description: "4 × Food parcel @ $25", status: "paid", asnaf: 1, deliveries: [{ pda: "D", invoice: "I1", witness: "W", photo: "", count: 10, condition: "ok", at: now }], receipts: [{ pda: "R1", invoice: "I1", asnaf: 1, byCode: false, confirmed: true, issuer: "RECIPIENT_WALLET", at: now }, { pda: "R2", invoice: "I1", asnaf: 1, byCode: true, confirmed: true, issuer: "W", at: now }] },
  { ...base, pda: "I2", amount: 50, status: "paid", asnaf: 1, deliveries: [{ pda: "D2", invoice: "I2", witness: "W", photo: "", count: 3, condition: "partial", at: now }] },
  { ...base, pda: "I3", amount: 80, status: "pending", asnaf: 2 },
  { ...base, pda: "I4", amount: 20, status: "pending" },
] as never[];
const review: Review = { id: "r", campaign: 7, asnaf: [1, 2], method: "in-kind goods", policy: "Our zakat policy v1", reviewer: "Sample Charity", at: now, expert: null, by: "A" };
const dispute: Dispute = { id: "d", campaign: 7, invoice: "I2", raisedBy: "recipient", reason: "Half the parcels missing", at: now, by: "A" };

test("allocated vs paid vs confirmed vs short vs disputed, by asnaf", () => {
  const r = campaignReport(camp, invs, [review], [dispute]);
  assert.deepEqual([r.collected, r.distributed, r.pending, r.left], [300, 150, 80, 150]);
  // 1 of 4 parcels confirmed with a witness code (the wallet's own claim is not counted): $25 of $100
  assert.deepEqual(r.asnaf[0], { asnaf: 1, name: "Fuqara", allocated: 150, paid: 150, delivered: 25, short: 50, disputes: 1, units: 5, confirmedUnits: 1 });
  assert.equal(r.asnaf[1].allocated, 80);
  assert.equal(r.expertMissing, true);
});
test("the work list names every open step, missing expert review included", () => {
  const w = workList([camp], invs, [review], [dispute]).map((x) => x.what);
  for (const k of ["Expert review", "Asnaf tag", "Payout", "Short delivery", "Recipient confirmation", "Dispute"]) assert.ok(w.includes(k), k);
  assert.ok(workList([camp], [], [], []).some((x) => x.what === "Eligibility review"));
});
test("the CSV has the Solana references and no recipient identity", () => {
  const csv = zakatCsv({ campaigns: [camp], invoices: invs }, [7], () => "=HYPERLINK(evil)");
  assert.match(csv, /I1,Fuqara,100\.00,paid/);
  assert.match(csv, /R1/);
  assert.doesNotMatch(csv, /RECIPIENT_WALLET/);
  assert.match(csv, /"'=HYPERLINK\(evil\)"/);
  assert.equal(csv.split("\r\n").length, 4); // header + 3 tagged invoices
});
