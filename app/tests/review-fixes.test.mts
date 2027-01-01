// Review of 2 January 2027: a waiting payment blocks a second one, a checkpoint never ends a year from an
// unread balance, a payment for someone else is never counted as mine, one EVM wallet is counted once.
import test from "node:test";
import assert from "node:assert/strict";
import { clearPending, pendingKey, readPending, savePending, type PendingStore } from "../lib/zakatPending.ts";
import { checkpointBlock, endsHawl } from "../lib/checkpoint.ts";
import { directClassOf } from "../lib/zakatLink.ts";
import { addWallet, normalList, type WalletEntry } from "../lib/walletZakat.ts";

const mem = (): PendingStore & { m: Map<string, string> } => { const m = new Map<string, string>(); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) }; };

test("a signed payment waits per wallet and program until it is settled", () => {
  const s = mem(), p = { record: { a: 1 }, sig: "S1", label: "$25", at: 1, lastValid: 9 };
  savePending(s, "W1", "P", p);
  assert.deepEqual(readPending(s, "W1", "P"), p); // a reload, another tab or the other page finds it
  assert.equal(readPending(s, "W2", "P"), null);
  assert.equal(readPending(s, "W1", "P2"), null);
  assert.equal(readPending(s, "", "P"), null);
  clearPending(s, "W1", "P", "S0"); // another payment's end does not free this one
  assert.equal(readPending(s, "W1", "P")?.sig, "S1");
  clearPending(s, "W1", "P", "S1");
  assert.equal(readPending(s, "W1", "P"), null);
  s.setItem(pendingKey("W1", "P"), "{broken");
  assert.equal(readPending(s, "W1", "P"), null);
});

test("a checkpoint needs every source read, and only real loss ends the year", () => {
  const ok = { ready: true, unread: 0, connectedUnread: false, complete: true };
  assert.equal(checkpointBlock(ok), null);
  assert.match(checkpointBlock({ ...ok, ready: false })!, /loading/);
  assert.match(checkpointBlock({ ...ok, unread: 1 })!, /1 wallet is not/);
  assert.match(checkpointBlock({ ...ok, unread: 2 })!, /2 wallets are not/);
  assert.match(checkpointBlock({ ...ok, connectedUnread: true })!, /connected wallet/);
  assert.match(checkpointBlock({ ...ok, complete: false })!, /price/);
  assert.equal(endsHawl("hanafi", 1, 100), false);
  assert.equal(endsHawl("hanafi", 0, 100), true);
  assert.equal(endsHawl("shafii", 99, 100), true);
  assert.equal(endsHawl("hanbali", 100, 100), false);
});

test("a payment made for someone else is never mine, even when its receipt was never saved", () => {
  const once = "whitedon:zakat-once:aa", pay = "whitedon:zakat:bb";
  assert.equal(directClassOf([once], [], "demo"), "other");
  assert.equal(directClassOf([once], [{ memo: once, track: "x" }], "demo"), "other");
  assert.equal(directClassOf([pay], [{ memo: pay, track: "x" }], "demo"), "other");
  assert.equal(directClassOf([pay], [{ memo: pay, track: "me" }], "demo"), "pending");
  assert.equal(directClassOf([pay], [{ memo: pay, track: "me", demo: true }], "demo"), "demo");
  assert.equal(directClassOf([pay], [], "demo"), "pending");
  assert.equal(directClassOf([], [], "demo"), "page");
  assert.equal(directClassOf(["hello"], [], "demo"), "page");
});

test("an EVM address is one wallet in any letter case; a Solana address is not changed", () => {
  const a = "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045", sol = "4kzHUqtNsLr6afNvERXTmAiDXywppuRhN9fahY9jErVz";
  let l: WalletEntry[] = addWallet([], { address: a, net: "evm" });
  l = addWallet(l, { address: a.toLowerCase(), net: "evm" });
  assert.equal(l.length, 1);
  assert.equal(addWallet(l, { address: sol, net: "mainnet" })[1].address, sol);
  // a list saved before this fix
  assert.equal(normalList([{ address: a, net: "evm", share: 5 }, { address: a.toLowerCase(), net: "evm" }]).length, 1);
});
