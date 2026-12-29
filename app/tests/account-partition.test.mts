// One account snapshot split by type (lib/accountPartition): what is kept, padded, left out or unknown.
import { test } from "node:test";
import assert from "node:assert/strict";
import { partition, type AccountCoder } from "../lib/accountPartition.ts";

const DISC: Record<string, number> = { donation: 1, campaign: 2, config: 3, receipt: 4, zakatLedger: 5 };
// a fake coder: discriminator = 1 byte; a donation must be 3 bytes after padding (disc, amount, kind)
const coder: AccountCoder = {
  accountDiscriminator: (n) => Buffer.from([DISC[n]]),
  decode: (n, d) => {
    if (d[1] === 0xff) throw new Error(`cannot decode ${n}`);
    if (n === "donation") { if (d.length < 3) throw new Error("too short"); /* like borsh, trailing bytes are ignored */ return { amount: d[1], kind: d[2] }; }
    return { v: d[1] };
  },
};
const acc = (pubkey: string, ...bytes: number[]) => ({ pubkey, account: { data: Buffer.from(bytes) } });

test("donations keep their own address (quiet gifts are matched by it), old ones are padded, bad ones skipped", () => {
  const p = partition([acc("quietPda", 1, 7, 1), acc("legacyPda", 1, 9), acc("badPda", 1, 0xff, 0), acc("campaignPda", 2, 5)], coder);
  const ds = p.all("donation");
  assert.deepEqual(ds.map((d) => d.publicKey), ["quietPda", "legacyPda"]);
  assert.deepEqual(ds[1].account, { amount: 9, kind: 0 }, "a pre-v2 receipt gets kind 0");
  // the quiet set is keyed by donation address, so a quiet gift is still found and hidden by it
  const quiet = new Set(["quietPda"]);
  assert.equal(ds.filter((d) => quiet.has(d.publicKey)).length, 1);
  assert.deepEqual(p.all("campaign").map((c) => c.publicKey), ["campaignPda"]);
});

test("one campaign that cannot be read is left out with a warning; the others still load", () => {
  const warnings: string[] = [];
  const p = partition([acc("bad", 2, 0xff), acc("good", 2, 1)], coder, (m) => warnings.push(m));
  assert.deepEqual(p.all("campaign").map((c) => c.publicKey), ["good"]);
  assert.match(warnings.join(" "), /left out campaign bad/);
});

test("an unreadable optional type or config is left out with a warning, never fatal", () => {
  const warnings: string[] = [];
  const p = partition([acc("r1", 4, 0xff), acc("cfg", 3, 0xff)], coder, (m) => warnings.push(m));
  assert.deepEqual(p.optional("receipt", true), []);
  assert.deepEqual(p.optional("receipt", false), []);
  assert.equal(p.one("config", (k) => k === "cfg"), null);
  assert.equal(warnings.length, 2);
  const ok = partition([acc("cfg", 3, 4)], coder);
  assert.deepEqual(ok.one("config", (k) => k === "cfg"), { v: 4 });
});

test("zakat ledgers: unreadable is unknown (null), absent type is an empty list", () => {
  assert.equal(partition([acc("l", 5, 0xff)], coder).ledgers("zakatLedger", true), null);
  assert.deepEqual(partition([acc("l", 5, 0xff)], coder).ledgers("zakatLedger", false), []);
  assert.deepEqual(partition([acc("l", 5, 3)], coder).ledgers("zakatLedger", true)!.map((r) => r.account), [{ v: 3 }]);
});
