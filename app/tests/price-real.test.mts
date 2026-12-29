// /prices showed "10 real" hot meals and "4 real" hygiene kits: those were demo runs, Squads tests and
// old campaigns without rules. A price counts as real only for a desk-verified new-rules campaign of a
// real charity; on today's devnet data that is none.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isDemoCampaign } from "../lib/priceReal.ts";

const ORG = "OrgKey1111111111111111111111111111111111111";
const reg = {
  desk: "D", sandboxDesk: "S", suppliers: [], witnesses: [],
  independents: [
    { wallet: "IndReal", sandbox: false },
    { wallet: "IndSandbox", sandbox: true },
  ],
} as any;
const camp = (id: number, over: object) => ({ id, authority: "Charity", signers: [], rules: { independent: "IndReal" }, ...over }) as any;
const state = (c: any) => ({ campaigns: [c], registry: reg });

test("old runs without rules, the demo key, sandbox and unknown signers are demo data", () => {
  assert.equal(isDemoCampaign(7, state(camp(7, { rules: null, authority: ORG })), ORG), true, "old no-rules run by the demo key");
  assert.equal(isDemoCampaign(1082174278, state(camp(1082174278, { rules: null })), ORG), true, "Squads test without rules");
  assert.equal(isDemoCampaign(500, state(camp(500, { authority: ORG })), ORG), true, "demo charity key");
  assert.equal(isDemoCampaign(501, state(camp(501, { rules: { independent: "IndSandbox" } })), ORG), true, "sandbox signer");
  assert.equal(isDemoCampaign(502, state(camp(502, { rules: { independent: "Nobody" } })), ORG), true, "signer not in the registry");
  assert.equal(isDemoCampaign(503, { campaigns: [], registry: reg }, ORG), true, "campaign not readable");
});

test("a desk-verified new-rules campaign of another charity is real", () => {
  assert.equal(isDemoCampaign(600, state(camp(600, {})), ORG), false);
});
