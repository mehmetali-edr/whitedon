// "Zakat eligible" was shown on cards with no review recorded. The label now says what it is: the
// campaign's category, a sample, not reviewed; a recorded review shows instead when there is one.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { zakatLabel, ZAKAT_NOT_REVIEWED, ZAKAT_NOT_REVIEWED_SHORT, ZAKAT_REFUND_NOTE } from "../lib/zakatLabel.ts";

test("no review: category, sample, not reviewed (short form on cards)", () => {
  assert.equal(zakatLabel(3, []), "Zakat category, sample, not reviewed");
  assert.equal(zakatLabel(3, null), ZAKAT_NOT_REVIEWED);
  assert.equal(zakatLabel(3, [{ campaign: 4, reviewer: "x" }], true), ZAKAT_NOT_REVIEWED_SHORT);
  assert.equal(ZAKAT_NOT_REVIEWED_SHORT, "Zakat category · sample");
});

test("a recorded review shows the real status, newest first", () => {
  const reviews = [{ campaign: 3, reviewer: "Old desk", at: 1 }, { campaign: 3, reviewer: "Zakat committee", at: 5 }];
  assert.equal(zakatLabel(3, reviews), "Zakat category, reviewed by Zakat committee");
  assert.equal(zakatLabel(3, reviews, true), "Zakat category · reviewed");
});

test("the old claims are gone from the pages", () => {
  const root = path.resolve(import.meta.dirname, "..");
  const files = ["components/CampaignShelf.tsx", "components/Bits.tsx", "app/zakat/page.tsx", "app/page.tsx", "app/zakat/wallet/page.tsx", "app/for-charities/page.tsx", "app/campaign/[id]/page.tsx", "components/CampaignRules.tsx"];
  const text = files.map((f) => fs.readFileSync(path.join(root, f), "utf8")).join("\n");
  for (const gone of ["Zakat eligible", "Zakat-eligible", "choose an eligible cause", "passes it to the campaigns as your agent", "covered by the platform", "See who your zakat reached", "donors take back what is left ("]) assert.ok(!text.includes(gone), gone);
  assert.ok(text.includes(ZAKAT_REFUND_NOTE.split(".")[1].trim()), "the zakat refund line is shown");
});
