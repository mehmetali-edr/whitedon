// Invoices of campaigns run from the charity's own wallet: payee, line and seat names. Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@solana/web3.js";
import { CHAIN } from "../lib/chain.ts";
import { invoiceLine, isTestCampaign, ownRun, payableSuppliers, payeeProblem, seatLabel } from "../lib/ownCampaign.ts";

const w = () => Keypair.generate().publicKey.toBase58();
const [org, a, b, ind, real, box, off] = Array.from({ length: 7 }, w);
const base = { pda: "", verifiedAt: 1, registrar: "" };
const reg = (sandboxIndependent: boolean) => ({
  desk: null, sandboxDesk: null, witnesses: [],
  independents: [{ ...base, wallet: ind, active: true, sandbox: sandboxIndependent, name: "N", title: "T", firm: "", licence: "L" }],
  suppliers: [[real, true, false], [box, true, true], [off, false, false], [a, true, false]].map(([wallet, active, sandbox]) => ({ ...base, wallet: wallet as string, active: active as boolean, sandbox: sandbox as boolean, legalName: "S", vkn: "1", city: "C" })),
});
const c = { authority: org, signers: [a, ind, b], rules: { pda: "", independent: ind, accepted: true, adoptedAt: 1 } };

test("a real campaign pays desk-verified suppliers only", () => {
  assert.equal(payeeProblem(real, c, reg(false)), null);
  assert.match(payeeProblem(box, c, reg(false))!, /sandbox test entry/);
  assert.deepEqual(payableSuppliers(c, reg(false)).map((s) => s.wallet), [real]);
  assert.equal(isTestCampaign(c, reg(false)), false);
});
test("a test campaign may also pay sandbox suppliers", () => {
  assert.equal(payeeProblem(box, c, reg(true)), null);
  assert.deepEqual(payableSuppliers(c, reg(true)).map((s) => s.wallet), [real, box]);
});
test("payees that are always refused", () => {
  assert.match(payeeProblem(org, c, reg(true))!, /never be paid/);
  assert.match(payeeProblem(a, c, reg(true))!, /never be paid/);
  assert.match(payeeProblem(off, c, reg(true))!, /revoked/);
  assert.match(payeeProblem(w(), c, reg(true))!, /not in the registry/);
  assert.match(payeeProblem("nope", c, reg(true))!, /Choose a supplier/);
  assert.match(payeeProblem(real, c, undefined)!, /not in the registry/);
});
test("the invoice line", () => {
  const l = invoiceLine({ qty: "6", item: " Hygiene   kit ", unit: "18" });
  assert.deepEqual(l, { description: "6 × Hygiene kit @ $18", total: 108, line: { qty: 6, item: "Hygiene kit", unit: 18 } });
  for (const bad of [{ qty: 1.5, item: "x", unit: 1 }, { qty: 0, item: "x", unit: 1 }, { qty: 1, item: "", unit: 1 }, { qty: 1, item: "x", unit: 0 }, { qty: 1, item: "ğ".repeat(60), unit: 1 }, { qty: "abc", item: "x", unit: 1 }])
    assert.ok("error" in invoiceLine(bad), JSON.stringify(bad));
});
test("seat names: the samples have roles, a charity's own signers do not", () => {
  assert.ok(ownRun(c) && !ownRun({ authority: CHAIN.org }));
  assert.deepEqual([0, 1, 2].map((i) => seatLabel(c, i)), ["Signer 1", "Independent signer", "Signer 3"]);
  assert.equal(seatLabel({ ...c, authority: CHAIN.org }, 0), "Field coordinator");
});
