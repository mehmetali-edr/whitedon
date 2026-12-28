// "Pay by card" buttons: hidden when card payments are off; the handover carries no more than it should.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PREFILL_TTL_SECS, cardButtonVisible, filsField, makePrefill, paymentsOn, readPrefill, usdCentsToFils } from "../lib/payments/prefill.ts";

test("flag: off in production by default, on in previews and locally, the env flag wins", () => {
  assert.equal(paymentsOn({ VERCEL_ENV: "production" }), false);
  assert.equal(paymentsOn({ VERCEL_ENV: "production", GUEST_PAYMENTS: "on" }), true);
  assert.equal(paymentsOn({ VERCEL_ENV: "preview" }), true);
  assert.equal(paymentsOn({}), true);
  assert.equal(paymentsOn({ VERCEL_ENV: "preview", GUEST_PAYMENTS: "off" }), false);
});

test("flag off: no button anywhere; on: everywhere, and on campaign pages only for the campaign it takes", () => {
  const off = { enabled: false, campaigns: [] };
  const on = { enabled: true, campaigns: ["engineering-scholarships"] };
  for (const slug of [undefined, "engineering-scholarships"]) {
    assert.equal(cardButtonVisible(off, slug), false);
    assert.equal(cardButtonVisible(null, slug), false, "status not read yet or failed: no button");
  }
  assert.equal(cardButtonVisible(on), true);
  assert.equal(cardButtonVisible(on, "engineering-scholarships"), true);
  assert.equal(cardButtonVisible(on, "village-library"), false);
});

test("dollars to dirhams at the fixed peg, in whole fils", () => {
  assert.equal(usdCentsToFils(100), 367); // $1.00 → AED 3.6725 → 367 fils (rounded)
  assert.equal(usdCentsToFils(27230), 100002); // $272.30 → AED 1,000.02 (1000.02175)
  assert.equal(usdCentsToFils(10000_00), 3672500);
  assert.equal(filsField(100002), "1000.02");
});

test("the handover: amount only from a valid result, read once within 30 minutes", () => {
  const now = 1_800_000_000;
  const p = makePrefill("zakat", "calculator", 27230, now);
  assert.deepEqual(p, { purpose: "zakat", from: "calculator", usdCents: 27230, fils: 100002, at: now });
  for (const bad of [null, 0, -5, 12.5]) assert.deepEqual(makePrefill("zakat", "calculator", bad, now), { purpose: "zakat", from: "calculator", at: now }, String(bad));
  assert.deepEqual(readPrefill(JSON.stringify(p), now + 60), p);
  assert.equal(readPrefill(JSON.stringify(p), now + PREFILL_TTL_SECS + 1), null, "too old");
  assert.equal(readPrefill(JSON.stringify({ ...p, at: now + 3600 }), now), null, "from the future");
  assert.equal(readPrefill("{not json", now), null);
  assert.equal(readPrefill(JSON.stringify({ ...p, purpose: "gift" }), now), null);
  assert.equal(readPrefill(JSON.stringify({ ...p, from: "elsewhere" }), now), null);
  // a tampered fils value is ignored: the amount is worked out again from the cents
  assert.equal(readPrefill(JSON.stringify({ ...p, fils: 1 }), now)!.fils, 100002);
  // nothing about wealth travels: only purpose, source, time and the amount to pay
  assert.deepEqual(Object.keys(p).sort(), ["at", "fils", "from", "purpose", "usdCents"]);
});

import { demoControlsOn } from "../lib/payments/prefill.ts";

test("demo controls: off in production unless GUEST_DEMO_CONTROLS=on; previews on unless =off", () => {
  assert.equal(demoControlsOn({ VERCEL_ENV: "production" }), false);
  assert.equal(demoControlsOn({ VERCEL_ENV: "production", GUEST_DEMO_CONTROLS: "on" }), true);
  assert.equal(demoControlsOn({ VERCEL_ENV: "production", GUEST_DEMO_CONTROLS: "yes" }), false, "only the exact word turns it on");
  assert.equal(demoControlsOn({ VERCEL_ENV: "preview" }), true);
  assert.equal(demoControlsOn({ VERCEL_ENV: "preview", GUEST_DEMO_CONTROLS: "off" }), false);
});

import { DEMO_TTL_SECS, demoTtl, workPrefixFrom } from "../lib/workStore.ts";

test("store prefix: previews by default, a production demo prefix allowed, nothing that could hit live keys", () => {
  assert.equal(workPrefixFrom(undefined), "dubai-preview:");
  assert.equal(workPrefixFrom(""), "dubai-preview:");
  assert.equal(workPrefixFrom("dubai-demo:"), "dubai-demo:");
  for (const bad of ["quiet-gifts:", "zdemo:", "dubai-demo", "Dubai-demo:", "dubai-:", ":", "whitedon-sol:", "dubai-demo:x"]) assert.throws(() => workPrefixFrom(bad), /not allowed/, bad);
});

test("expiry: 90 days, and only ever on this work's own keys", () => {
  assert.equal(demoTtl("dubai-preview:pay:abc", "dubai-preview:"), DEMO_TTL_SECS);
  assert.equal(DEMO_TTL_SECS, 7_776_000);
  for (const live of ["quiet-gifts", "zdemo:run1", "pay:abc", "dubai-demo:pay:abc"]) assert.throws(() => demoTtl(live, "dubai-preview:"), /Refusing/, live);
});
