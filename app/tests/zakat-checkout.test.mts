import { test } from "node:test";
import assert from "node:assert/strict";
import { checkoutProblem, draftAge, readDraft } from "../lib/zakatCheckout.ts";
import { makePrefill, readPrefill, usdCentsToFils } from "../lib/payments/prefill.ts";

test("checkout preserves the selected cause and cents within this tab's draft lifetime", () => {
  const d = {slug:"earthquake-relief",amount:"570.27",at:1000};
  const raw = JSON.stringify(d);
  assert.deepEqual(readDraft(raw, 1001), d);
  assert.equal(readDraft(raw, 999), null);
  assert.equal(readDraft(raw, 1001 + draftAge), null);
  for (const amount of ["-2","NaN","5.123","1e3"]) assert.equal(readDraft(JSON.stringify({...d, amount}),1000), null);
  assert.equal(readDraft("{", 1000),null);
});

test("only open, approved campaigns with verified organizations and unmet need can be selected", () => {
  const open = {closed:false, verified:true, approved:true, remaining:1};
  assert.equal(checkoutProblem(open),null);
  for(const change of [{closed:true},{verified:false},{approved:false},{remaining:0}])
    assert.ok(checkoutProblem({...open,...change}));
});

test("card handoff retains campaign and recomputes fils instead of trusting supplied conversion", () => {
  for(const slug of ["earthquake-relief","engineering-scholarships"]) {
    const p = makePrefill("zakat","campaign",57027,100,slug);
    const saved = readPrefill(JSON.stringify({...p,fils:1}),110);
    assert.equal(saved?.slug,slug);
    assert.equal(saved?.fils,usdCentsToFils(57027));
    assert.equal(saved?.purpose,"zakat");
  }
});
