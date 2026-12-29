// Tracking links for family: private links are unguessable, expire, can be revoked, and never leak a quiet gift.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkShare, newToken, shareDays, shareText, tokenHash, validToken, whatsappUrl, MAX_DAYS } from "../lib/shareLinks.ts";

const R = "EEvCdDwFwSVDr8jRb2UB5VyKhVvbAKBoiJX6aRLKAuRa";
const rec = { receipt: R, donor: "W", createdAt: 1000, expiresAt: 1000 + 30 * 86400 };

test("a private link is 32 random bytes; only its hash is stored", () => {
  const a = newToken(), b = newToken();
  assert.notEqual(a, b);
  assert.ok(validToken(a));
  assert.equal(a.length, 43);
  assert.equal(tokenHash(a).length, 64);
  assert.notEqual(tokenHash(a), a);
  assert.equal(tokenHash(a), tokenHash(a));
});

test("guessed, short or malformed links open nothing", () => {
  for (const t of ["", "abc", R, "WD-ABCD-1234", "x".repeat(42), "x".repeat(44), "a/b".padEnd(43, "c"), null, 12]) assert.equal(validToken(t), false, String(t));
  assert.deepEqual(checkShare(null, R, 2000), { ok: false, reason: "unknown" });
});

test("an expired link is refused", () => {
  assert.equal(checkShare(rec, R, rec.expiresAt - 1).ok, true);
  assert.deepEqual(checkShare(rec, R, rec.expiresAt), { ok: false, reason: "expired" });
});

test("a revoked link is refused, even before it expires", () => {
  assert.deepEqual(checkShare({ ...rec, revoked: 1500 }, R, 1600), { ok: false, reason: "revoked" });
});

test("a link made for one gift does not open another", () => {
  assert.deepEqual(checkShare(rec, "8HcduXdojVHqpEHtSuNXigo1Dprk3v7MRmgy1Giwk7wa", 2000), { ok: false, reason: "other gift" });
});

test("link lifetimes are bounded", () => {
  assert.equal(shareDays(7), 7);
  assert.equal(shareDays(1000), MAX_DAYS);
  assert.equal(shareDays(0), 30);
  assert.equal(shareDays("abc"), 30);
});

test("the WhatsApp text has no amount and no wallet, quiet or not", () => {
  const url = "https://whitedon.vercel.app/track/" + R;
  for (const quiet of [true, false]) {
    const t = shareText("Scholarships for 40 engineering students", url, quiet);
    assert.ok(!/\$|AED|\d+\.\d\d/.test(t.replace(url, "")), t);
    assert.ok(!t.includes("4X2L"));
  }
  assert.match(shareText("X", url, true), /^A gift to/);
  const w = whatsappUrl("a b&c");
  assert.equal(w, "https://wa.me/?text=a%20b%26c");
});
