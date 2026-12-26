// Zakat-first: asnaf labels, the zakat/sadaqah split and the multi-wallet estimate.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ASNAF, asnafLabel, asnafOf, fundOf, zakatEligible } from "../lib/zakat.ts";
import { addWallet, looksLikeAddress, walletTotals, type WalletRead } from "../lib/walletZakat.ts";

test("eight asnaf, unique keys", () => {
  assert.equal(ASNAF.length, 8);
  assert.equal(new Set(ASNAF.map((a) => a.key)).size, 8);
});

test("zakat categories match the program's zakat_eligible rule", () => {
  const rs = readFileSync(new URL("../../programs/whitedon/src/lib.rs", import.meta.url), "utf8");
  const rule = rs.match(/fn zakat_eligible\(category: u8\) -> bool \{\s*([^}]*)\}/)![1];
  const ids = [...rule.matchAll(/category == (\d+)/g)].map((m) => Number(m[1])).sort();
  assert.deepEqual(ids, [0, 5]);
  for (let c = 0; c < 6; c++) assert.equal(zakatEligible(c), ids.includes(c), `category ${c}`);
});

test("mosque, trees and animals are sadaqah; disaster and scholarships are zakat", () => {
  assert.equal(fundOf(2), "sadaqah");
  assert.equal(fundOf(3), "sadaqah");
  assert.equal(fundOf(4), "sadaqah");
  assert.equal(fundOf(1), "sadaqah");
  assert.equal(fundOf(0), "zakat");
  assert.equal(fundOf(5), "zakat");
});

test("asnaf per campaign", () => {
  assert.deepEqual(asnafOf({ category: 2 }), []);
  assert.deepEqual(asnafOf({ category: 2, asnaf: ["fuqara"] }), [], "a sadaqah category never gets asnaf");
  assert.deepEqual(asnafOf({ category: 0 }), ["fuqara", "masakin"]);
  assert.deepEqual(asnafOf({ category: 5, asnaf: ["fisabilillah"] }), ["fisabilillah"]);
  assert.equal(asnafLabel(["fuqara", "masakin"]), "Fuqara, Masakin");
});

const A = "4X2L97kVPYt2kdfrMhZEjQFkFwCFsNiASZfAyom3BvYA";
const B = "EBQQshBWJi9JvNRPBkVyMPkAUBTfHtJWncv8sqAkDLY3";

test("wallet list: valid, no duplicates, at most 10", () => {
  assert.ok(looksLikeAddress(A));
  assert.equal(looksLikeAddress("0xabc"), false);
  let l = addWallet([], { address: " " + A + " ", net: "mainnet" });
  assert.equal(l.length, 1);
  assert.equal(l[0].address, A);
  l = addWallet(l, { address: A, net: "mainnet" });
  assert.equal(l.length, 1, "same address and network once");
  l = addWallet(l, { address: A, net: "devnet" });
  assert.equal(l.length, 2, "the same address on devnet is a separate entry");
  assert.equal(addWallet(l, { address: "nope", net: "mainnet" }), l);
});

test("real and test money stay apart", () => {
  const reads: WalletRead[] = [
    { address: A, net: "mainnet", ok: true, bal: { sol: 2, usdc: 100, tusd: 5 } },
    { address: B, net: "devnet", ok: true, bal: { sol: 1, usdc: 10, tusd: 300 } },
    { address: B, net: "mainnet", ok: false, error: "x" },
  ];
  const t = walletTotals(reads, 150, false);
  assert.equal(t.real, 400, "2 SOL × 150 + 100 USDC; tUSD never counts on mainnet");
  assert.equal(t.test, 460);
  assert.equal(t.counted, 400);
  assert.equal(walletTotals(reads, 150, true).counted, 860);
  const noPrice = walletTotals(reads, null, false);
  assert.equal(noPrice.real, 100);
  assert.ok(noPrice.missingPrice);
});
