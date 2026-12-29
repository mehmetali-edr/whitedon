// The stipend and sapling samples had been paid to "Test supplier B, food". They were rebuilt with an
// education provider and a tree nursery; the old campaigns stay on chain and are listed in the archive.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SHOWCASE_IDS, ARCHIVE, metaById, metaBySlug } from "../lib/catalog.ts";
import { SUPPLIERS } from "../lib/suppliers.ts";
import { STORY, invoicesOf } from "../scripts/showcase-data.mts";

test("saplings and scholarships are the rebuilt ids, the old ones are archived and still found", () => {
  assert.equal(metaBySlug("wildfire-saplings")?.id, 3_000_000_007);
  assert.equal(metaBySlug("engineering-scholarships")?.id, 3_000_000_009);
  for (const old of [3_000_000_005, 3_000_000_006]) {
    assert.ok(!SHOWCASE_IDS.includes(old));
    assert.ok(ARCHIVE.some((m) => m.id === old), `${old} is in the archive`);
    assert.ok(metaById(old), `${old} keeps its page, receipts and /track`);
  }
  assert.ok(!SHOWCASE_IDS.includes(3_000_000_008), "the misfire stays unlisted");
});

test("every showcase invoice is paid to a supplier of a fitting trade", () => {
  const fits: Record<number, RegExp> = { [3_000_000_007]: /tree nursery/, [3_000_000_009]: /education/ };
  for (const id of SHOWCASE_IDS) {
    assert.ok(STORY[id], `story for ${id}`);
    for (const i of invoicesOf(id)) if (fits[id]) assert.match(SUPPLIERS[i.supplier].name, fits[id]);
  }
});
