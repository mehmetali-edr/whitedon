// Demo records expire: the file store honours a TTL like Upstash does, and old data reads as before.
import { test } from "node:test";
import assert from "node:assert/strict";
import { unwrapTtl, wrapTtl } from "../lib/storeTtl.ts";

test("a value saved with a TTL reads back until it expires, then is gone", () => {
  const now = 1_800_000_000;
  const saved = JSON.parse(JSON.stringify(wrapTtl({ state: "succeeded" }, 90 * 24 * 3600, now)));
  assert.deepEqual(unwrapTtl(saved, now + 1), { state: "succeeded" });
  assert.deepEqual(unwrapTtl(saved, now + 90 * 24 * 3600 - 1), { state: "succeeded" });
  assert.equal(unwrapTtl(saved, now + 90 * 24 * 3600), null, "expired: the payment page then shows 'Test payment not found'");
});

test("without a TTL nothing changes: values are stored and read exactly as before", () => {
  const v = { campaigns: [1, 2], quiet: true };
  assert.equal(wrapTtl(v, undefined, 1), v);
  assert.deepEqual(unwrapTtl(v, 9_999_999_999), v);
  assert.equal(unwrapTtl(null, 1), null);
  assert.equal(unwrapTtl("pid-string", 1), "pid-string");
});
