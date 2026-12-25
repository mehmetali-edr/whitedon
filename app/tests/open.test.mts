// Rules for a campaign an organization opens itself, and reading the program's refusal. Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@solana/web3.js";
import { draftProblem, isCharityId, signerProblem } from "../lib/openRules.ts";
import { refusalFrom } from "../lib/sandboxRun.ts";

const w = () => Keypair.generate().publicKey.toBase58();
const [org, a, b, ind] = [w(), w(), w(), w()];
const reg = (active = true) => ({ desk: null, sandboxDesk: null, suppliers: [], witnesses: [], independents: [{ pda: "", wallet: ind, verifiedAt: 1, active, sandbox: false, registrar: "", name: "N", title: "T", firm: "", licence: "L" }] });

test("three different valid signers, one of them the registered independent", () => {
  assert.equal(signerProblem([a, ind, b], ind, org, reg()), null);
});
test("signer lists that are refused", () => {
  assert.match(signerProblem([a, ind], ind, org, reg())!, /three signers/);
  assert.match(signerProblem([a, ind, "nope"], ind, org, reg())!, /Signer 3 is not a valid/);
  assert.match(signerProblem([a, ind, a], ind, org, reg())!, /different wallet/);
  assert.match(signerProblem([a, ind, org], ind, org, reg())!, /own wallet/);
  assert.match(signerProblem([a, b, w()], ind, org, reg())!, /must be the independent/);
  assert.match(signerProblem([a, b, w()], b, org, reg())!, /not in the registry/);
  assert.match(signerProblem([a, ind, b], ind, org, reg(false))!, /not verified/);
  assert.match(signerProblem([a, ind, b], ind, org, undefined)!, /not in the registry/);
});
test("drafts that are refused", () => {
  const ok = { title: "Winter coats", category: 0, urgent: false, goalUsd: 500, location: "Kestovar", blurb: "Coats for the winter." };
  assert.equal(draftProblem(ok), null);
  assert.match(draftProblem({ ...ok, title: "ğ".repeat(40) })!, /64 bytes/);
  assert.match(draftProblem({ ...ok, category: 9 })!, /cause/);
  assert.match(draftProblem({ ...ok, goalUsd: NaN })!, /goal/);
  assert.match(draftProblem({ ...ok, blurb: "" })!, /sentence/);
});
test("organization campaigns have their own id range", () => {
  assert.ok(isCharityId(2_000_000_000) && !isCharityId(1_999_999_999) && !isCharityId(3_000_000_001));
});
test("the refusal shown is the program's own error", () => {
  const logs = ["Program X invoke [1]", "Program log: AnchorError thrown in programs/whitedon/src/lib.rs:140. Error Code: PayeeNotAllowed. Error Number: 6024. Error Message: The charity or a signer can never be paid.", "Program X failed"];
  assert.deepEqual(refusalFrom(logs), { code: "PayeeNotAllowed", message: "The charity or a signer can never be paid" });
  assert.equal(refusalFrom(["Program X failed: insufficient lamports"]), null);
});
