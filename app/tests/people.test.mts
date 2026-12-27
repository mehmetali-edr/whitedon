// Zakat for others: shared wallets never count the same money twice, each person has their own
// nisab, and the statement lists each gift once (lib/people, lib/walletZakat, lib/statement).
import { test } from "node:test";
import assert from "node:assert/strict";
import { ME, addPerson, dueFor, emptyPeople, overAllocated, ownedValue, personKey, personSeed, removePerson } from "../lib/people.ts";
import { walletTotals, type WalletRead } from "../lib/walletZakat.ts";
import { statementRows } from "../lib/statement.ts";

test("people: names stay local, Me keeps the old storage keys", () => {
  let p = emptyPeople("salt");
  p = addPerson(p, " Grandmother ", "g1");
  assert.equal(p.list[0].name, "Grandmother");
  assert.equal(p.active, "g1");
  assert.equal(addPerson(p, "grandmother", "g2"), p, "no duplicate names");
  assert.equal(addPerson(p, "Me", "g3"), p, "Me is taken");
  assert.equal(personKey("whitedon-zakat-wallets", ME), "whitedon-zakat-wallets");
  assert.equal(personKey("whitedon-zakat-wallets", "g1"), "whitedon-zakat-wallets:g1");
  assert.ok(!personSeed("salt", "g1").includes("Grandmother"), "the hashed text never holds the name");
  p = removePerson(p, "g1");
  assert.equal(p.list.length, 0);
  assert.equal(p.active, ME);
});

test("shared wallet: split by amount, the same money is counted once", () => {
  // a $10,000 wallet: $5,000 of it is Grandmother's
  assert.equal(ownedValue(10_000, 5_000, 0), 5_000, "Grandmother: her part");
  assert.equal(ownedValue(10_000, undefined, 5_000), 5_000, "Me: the rest");
  assert.equal(ownedValue(10_000, 5_000, 0) + ownedValue(10_000, undefined, 5_000), 10_000);
  // a part larger than the wallet is capped; the rest never goes below zero
  assert.equal(ownedValue(3_000, 5_000, 0), 3_000);
  assert.equal(ownedValue(3_000, undefined, 5_000), 0);
  assert.equal(overAllocated(10_000, [6_000, 6_000]), true);
  assert.equal(overAllocated(10_000, [5_000, 5_000]), false);
});

test("wallet totals apply each person's part", () => {
  const A = "4X2L97kVPYt2kdfrMhZEjQFkFwCFsNiASZfAyom3BvYA";
  const reads: WalletRead[] = [{ address: A, net: "mainnet", ok: true, coins: [{ mint: "SOL", amount: 100, decimals: 9, price: 100, verified: true }] }];
  assert.equal(walletTotals(reads, {}, false).real, 10_000);
  assert.equal(walletTotals(reads, {}, false, (_r, v) => ownedValue(v, 2_500, 0)).real, 2_500);
  assert.equal(walletTotals(reads, {}, false, (_r, v) => ownedValue(v, undefined, 2_500)).real, 7_500);
});

test("each person has their own nisab", () => {
  const nisab = 6_000;
  // Me above nisab, Grandmother below: only Me owes zakat
  assert.deepEqual(dueFor(10_000, 1_000, nisab), { net: 9_000, above: true, due: 225 });
  assert.deepEqual(dueFor(5_000, 0, nisab), { net: 5_000, above: false, due: 0 });
  // debts can take someone below nisab
  assert.equal(dueFor(7_000, 2_000, nisab).due, 0);
});

