// create_campaign accepts any u64 id. A campaign with an id above 2^53 made a.id.toNumber() throw and
// /api/state fail for everyone. A crafted account (never created on chain) is now left out with a
// warning, and the other campaigns still load.
import { test } from "node:test";
import assert from "node:assert/strict";
import { BorshAccountsCoder } from "@anchor-lang/core";
import idl from "../lib/idl/whitedon.json" with { type: "json" };
import { partition, tooBig } from "../lib/accountPartition.ts";

const coder = new BorshAccountsCoder(idl as never);
/** A Campaign account of all zeros (empty signers and title) with the given u64 id. */
function campaign(id: bigint) {
  const data = Buffer.concat([coder.accountDiscriminator("Campaign"), Buffer.alloc(400)]);
  data.writeBigUInt64LE(id, 8);
  return data;
}

test("a campaign with an id above 2^53 is left out, the others load", () => {
  const warnings: string[] = [];
  const raw = [
    { pubkey: "ok", account: { data: campaign(7n) } },
    { pubkey: "huge", account: { data: campaign(2n ** 60n) } },
    { pubkey: "max", account: { data: campaign(2n ** 64n - 1n) } },
  ];
  const rows = partition(raw, coder as never, (m) => warnings.push(m)).all("Campaign");
  assert.deepEqual(rows.map((r) => r.publicKey), ["ok"]);
  assert.equal((rows[0].account as { id: { toNumber(): number } }).id.toNumber(), 7);
  assert.equal(warnings.length, 2);
  assert.match(warnings[0], /left out Campaign huge: id is too large/);
});

test("the largest safe id still loads; nested numbers are checked", () => {
  const raw = [{ pubkey: "edge", account: { data: campaign(2n ** 53n - 1n) } }];
  assert.equal(partition(raw, coder as never).all("Campaign").length, 1);
  assert.equal(tooBig({ a: { b: { toNumber: () => 0, bitLength: () => 60 } } }), "a.b");
  assert.equal(tooBig({ a: { toNumber: () => 0, bitLength: () => 10 } }), null);
});
