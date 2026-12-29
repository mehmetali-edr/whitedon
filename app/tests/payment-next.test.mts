// Every payment state says what happened and offers one way on; the demo never skips evidence.
import { test } from "node:test";
import assert from "node:assert/strict";
import { nextFor } from "../lib/payments/next.ts";
import type { PayState } from "../lib/payments/model.ts";

const base = { method: "card" as const, kept: 100000, testControls: true, resumable: true, settled: false, allocated: false, delivered: false };
const ALL: PayState[] = ["pending", "succeeded", "failed", "cancelled", "refunded_partial", "refunded", "chargeback", "unknown", "needs_review"];

test("every state has a message and at most one button", () => {
  for (const state of ALL) for (const method of ["card", "aani"] as const) {
    const n = nextFor({ ...base, state, method });
    assert.ok(n.text.length > 10, state);
    assert.ok(n.action === null || n.action.label.length > 0, state);
  }
});

test("dead ends get a way on: failed, cancelled, expired, refunded, chargeback, review start a new payment", () => {
  for (const state of ["failed", "cancelled", "refunded", "chargeback", "needs_review"] as const) {
    const n = nextFor({ ...base, state });
    assert.equal(n.action?.kind, "retry", state);
    if (state !== "needs_review") assert.match(n.text, /Nothing/);
  }
  assert.match(nextFor({ ...base, state: "cancelled", method: "aani" }).text, /No answer came in time/);
});

test("waiting resumes the same order; unknown re-checks; neither opens a new payment", () => {
  assert.equal(nextFor({ ...base, state: "pending" }).action?.kind, "resume");
  assert.equal(nextFor({ ...base, state: "pending", resumable: false }).action?.kind, "recheck");
  // Tap's page cannot be reopened: a stuck payment gets a way out, the old one closes by itself
  const stuck = nextFor({ ...base, state: "pending", resumable: false, closesItself: true });
  assert.equal(stuck.action?.kind, "retry");
  assert.match(stuck.text, /closes by itself within 10 minutes, and nothing is taken twice/);
  assert.equal(nextFor({ ...base, state: "unknown" }).action?.kind, "recheck");
});

test("after payment: who does the next step, and in the demo which control moves it", () => {
  let n = nextFor({ ...base, state: "succeeded" });
  assert.match(n.text, /provider settles it/);
  assert.match(n.text, /Settle to the charity/);
  assert.equal(n.action?.kind, "controls");
  n = nextFor({ ...base, state: "succeeded", settled: true });
  assert.match(n.text, /Allocate to the scholarship/);
  n = nextFor({ ...base, state: "succeeded", settled: true, allocated: true, delivered: true });
  assert.equal(n.action?.kind, "zakat");
  // outside the demo nothing is offered that would move a step
  assert.equal(nextFor({ ...base, state: "succeeded", testControls: false }).action, null);
  assert.match(nextFor({ ...base, state: "refunded_partial", kept: 80000 }).text, /AED\u00a0800\.00 kept/);
});

import { OWNER_COOKIE, isOwner, newOwnerToken, ownerCookie, ownerHashOf, ownerToken } from "../lib/payments/owner.ts";

test("demo controls belong to the browser that made the payment; a shared link only lets others follow", () => {
  const mine = newOwnerToken(), theirs = newOwnerToken();
  const r = { ownerHash: ownerHashOf(mine) };
  assert.equal(isOwner(r, mine), true);
  assert.equal(isOwner(r, theirs), false);
  assert.equal(isOwner(r, null), false);
  assert.equal(isOwner({}, mine), false, "an old record without an owner belongs to nobody");
  assert.equal(ownerToken(`a=1; ${OWNER_COOKIE}=${mine}; b=2`), mine);
  assert.equal(ownerToken(`${OWNER_COOKIE}=short`), null);
  assert.equal(ownerToken(null), null);
  const c = ownerCookie(mine, true);
  for (const part of ["HttpOnly", "SameSite=Lax", "Secure", "Path=/api/payments"]) assert.ok(c.includes(part), part);
  assert.notEqual(r.ownerHash, mine, "the record keeps a hash, never the token");
});
