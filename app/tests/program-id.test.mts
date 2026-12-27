// One program address everywhere, and the IDL is the code of this branch (lib/chain, docs/PROGRAM-VERSIONS.md).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const root = new URL("../../", import.meta.url);
const read = (p: string) => fs.readFileSync(new URL(p, root), "utf8");

test("declare_id, Anchor.toml, chain-config and the IDL name the same program", () => {
  const id = read("programs/whitedon/src/lib.rs").match(/declare_id!\("(\w+)"\)/)![1];
  const toml = [...read("Anchor.toml").matchAll(/whitedon = "(\w+)"/g)].map((m) => m[1]);
  const cfg = JSON.parse(read("app/lib/chain-config.json")).programId;
  const idl = JSON.parse(read("app/lib/idl/whitedon.json"));
  assert.ok(toml.length && toml.every((t) => t === id));
  assert.equal(cfg, id);
  assert.equal(idl.address, id);
  // no other program address hides inside the IDL
  assert.deepEqual([...new Set(JSON.stringify(idl).match(/"address":"(\w{43,44})"/g)?.filter((s) => !/1111111111|Token|ATok|Sysvar/.test(s)))], [`"address":"${id}"`]);
});
test("the versions document names every deployment and this branch's version", () => {
  const doc = read("docs/PROGRAM-VERSIONS.md");
  for (const k of ["Gu1yUXDiByD1bJc32mCkzHESejatt8qFYgDcfuU3RGdu", "4Tdr913yzFNB2XS9vbdLEVqGttYYgNwQHhbePNqhPxDX", "v9", "NEXT_PUBLIC_PROGRAM_ID"]) assert.ok(doc.includes(k), k);
});
