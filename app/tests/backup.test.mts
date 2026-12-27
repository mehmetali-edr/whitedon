// Moving zakat records to a new device (lib/backup).
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeBackup, planRestore, periodReminder, restoreWrites } from "../lib/backup.ts";

const people = (salt: string, names: string[]) => JSON.stringify({ salt, list: names.map((name, i) => ({ id: "p" + i, name })), active: "me" });
const device = { "whitedon-zakat-people": people("aaa", ["Grandmother"]), "whitedon-my-assets": '{"cash":"15000"}', "whitedon-my-assets:p0": '{"gold":"20"}', "whitedon-theme": "dark", "whitedon-lang": "en" };

test("a backup holds only zakat records, per person", () => {
  const b = makeBackup(Object.entries(device));
  assert.deepEqual(Object.keys(b.data).sort(), ["whitedon-my-assets", "whitedon-my-assets:p0", "whitedon-zakat-people"]);
});
test("restore on a new, empty device: everything comes back, the salt included", () => {
  const raw = JSON.stringify(makeBackup(Object.entries(device)));
  const plan = planRestore(raw, {});
  assert.ok(plan.ok);
  if (plan.ok) assert.deepEqual([plan.people, plan.replaces, plan.otherSalt], [["Me", "Grandmother"], [], false]);
  const w = Object.fromEntries(restoreWrites(raw, {}));
  assert.equal(JSON.parse(w["whitedon-zakat-people"]).salt, "aaa");
});
test("restore over other records: they are kept under a dated key, and a different salt is reported", () => {
  const raw = JSON.stringify(makeBackup(Object.entries(device)));
  const here = { "whitedon-zakat-people": people("bbb", ["Father"]), "whitedon-my-assets": '{"cash":"1"}' };
  const plan = planRestore(raw, here);
  assert.ok(plan.ok && plan.otherSalt && plan.replaces.length === 2);
  const w = restoreWrites(raw, here, new Date("2026-12-27T10:00:00Z"));
  const kept = JSON.parse(w[0][1]);
  assert.match(w[0][0], /^whitedon-backup-before-restore-2026-12-27/);
  assert.equal(kept.data["whitedon-my-assets"], '{"cash":"1"}');
});
test("a damaged or foreign file is refused", () => {
  assert.equal(planRestore("not json", {}).ok, false);
  assert.equal(planRestore('{"kind":"x","data":{}}', {}).ok, false);
  assert.equal(planRestore('{"kind":"whitedon-zakat-backup","version":1,"data":{"whitedon-zakat-people":"{bad"}}', {}).ok, false);
  assert.equal(planRestore('{"kind":"whitedon-zakat-backup","version":9,"data":{}}', {}).ok, false);
});
test("the reminder is a calendar file the person downloads", () => {
  const ics = periodReminder(new Date("2027-03-01T00:00:00Z"), "Grandmother", "https://example.test/zakat/wallet");
  assert.match(ics, /DTSTART;VALUE=DATE:20270301/);
  assert.match(ics, /TRIGGER:-P3D/);
});
