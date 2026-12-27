// Zakat-first: asnaf labels, the zakat/sadaqah split and the multi-wallet estimate.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ASNAF, asnafLabel, asnafOf, fundOf, zakatEligible } from "../lib/zakat.ts";
import { addWallet, addressKind, classify, coinKey, looksLikeAddress, walletTotals, type Coin, type WalletRead } from "../lib/walletZakat.ts";
import { decodeBalanceResults, encodeBalanceCalls, isEvmAddress, toChecksum } from "../lib/evm.ts";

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

const E = "0x28C6c06298d514Db089934071355E5743bf21d60";

test("wallet list: valid, no duplicates, at most 10, right kind for the network", () => {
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
  assert.equal(addWallet(l, { address: E, net: "mainnet" }), l, "an EVM address is not a Solana wallet");
  assert.equal(addWallet(l, { address: A, net: "evm" }), l, "a Solana address is not an EVM wallet");
  assert.equal(addWallet(l, { address: E, net: "evm" }).length, 3);
});

test("address kind: Solana base58 or EVM 0x with EIP-55 checksum", () => {
  assert.equal(addressKind(A), "solana");
  assert.equal(addressKind(E), "evm");
  assert.equal(addressKind(E.toLowerCase()), "evm", "all lower case has no checksum and is accepted");
  assert.equal(isEvmAddress(E.slice(0, -1) + "D"), false, "wrong checksum");
  assert.equal(toChecksum(E.toLowerCase()), E);
  assert.equal(addressKind("0x123"), null);
});

test("multicall: balanceOf calls encode and results decode", () => {
  const data = encodeBalanceCalls(E, ["0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48"]);
  assert.ok(data.startsWith("0x82ad56cb"));
  assert.equal((data.length - 10) / 2, 4 + 32 * 2 + 32 + 32 * 3 + 32 + 64 - 4);
  // one success (balance 5) and one failure, as aggregate3 returns them
  const w = (n: number | bigint) => BigInt(n).toString(16).padStart(64, "0");
  const ret = "0x" + w(0x20) + w(2) + w(0x40) + w(0x100) + w(1) + w(0x40) + w(32) + w(5) + w(0) + w(0x40) + w(0);
  assert.deepEqual(decodeBalanceResults(ret), [5n, null]);
});

const coin = (o: Partial<Coin>): Coin => ({ mint: "M", amount: 1, decimals: 6, ...o });

test("coins split into counted, unpriced, spam, dust and NFTs", () => {
  assert.equal(classify(coin({ price: 1, amount: 100, verified: true })), "counted");
  assert.equal(classify(coin({ amount: 100 })), "unpriced");
  assert.equal(classify(coin({ price: 1, amount: 100, verified: false, liquidity: 500 })), "spam", "unverified, little trading");
  assert.equal(classify(coin({ price: 1, amount: 100, verified: true, name: "Claim at www.x.com" })), "spam", "link in the name");
  assert.equal(classify(coin({ price: 1, amount: 100, verified: false, liquidity: 50_000 })), "counted", "unverified but well traded");
  assert.equal(classify(coin({ price: 0.001, amount: 100, verified: true })), "dust");
  assert.equal(classify(coin({ decimals: 0, amount: 1, price: 50 })), "nft");
  assert.equal(classify(coin({ mint: "SOL", price: 60, amount: 2 })), "counted", "SOL is never spam");
});

test("totals: real and test apart, the donor decides on the rest", () => {
  const reads: WalletRead[] = [
    { address: A, net: "mainnet", ok: true, coins: [coin({ mint: "SOL", amount: 2, price: 150, verified: true }), coin({ mint: "U", amount: 100, price: 1, verified: true }), coin({ mint: "X", amount: 1000, price: 0.5, verified: false, liquidity: 10 })] },
    { address: E, net: "evm", ok: true, coins: [coin({ mint: "eth:native", amount: 0.1, price: 2000, verified: true, chain: "Ethereum" })] },
    { address: B, net: "devnet", ok: true, coins: [coin({ mint: "SOL", amount: 1, price: 150, test: true }), coin({ mint: "T", amount: 300, price: 1, test: true, verified: true })] },
    { address: B, net: "mainnet", ok: false, error: "x" },
  ];
  const t = walletTotals(reads, {}, false);
  assert.equal(t.real, 600, "2 SOL × 150 + 100 USDC + 0.1 ETH × 2000; the spam coin is left out");
  assert.equal(t.test, 450);
  assert.equal(t.counted, 600);
  assert.equal(t.left.length, 1);
  assert.equal(t.left[0].cls, "spam");
  assert.equal(walletTotals(reads, {}, true).counted, 1050);
  assert.equal(walletTotals(reads, { [coinKey("mainnet", "X")]: true }, false).real, 1100, "ticked in by the donor");
  assert.equal(walletTotals(reads, { [coinKey("mainnet", "U")]: false }, false).real, 500, "ticked out by the donor");
});
