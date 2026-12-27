// The donation assistant's amounts (lib/money, lib/assistant rules).
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseMoney, parseNumber } from "../lib/money.ts";

test("10,50 USD is ten dollars fifty", () => {
  assert.deepEqual(parseMoney("10,50 USD", "en"), { amount: 10.5, currency: "USD" });
  assert.deepEqual(parseMoney("10,50 USD", "tr"), { amount: 10.5, currency: "USD" });
});
test("1.000 USD follows the donor's number format", () => {
  assert.equal((parseMoney("1.000 USD", "tr") as { amount: number }).amount, 1000);
  assert.equal((parseMoney("1.000 USD", "en") as { amount: number }).amount, 1);
  assert.equal((parseMoney("$1,000", "en") as { amount: number }).amount, 1000);
  assert.equal(parseNumber("1.234,56", "tr"), 1234.56);
  assert.equal(parseNumber("1,234.56", "en"), 1234.56);
  assert.equal((parseMoney("$2k", "en") as { amount: number }).amount, 2000);
});
test("100 TL is reported as TRY, never turned into $50", () => {
  assert.deepEqual(parseMoney("100 TL bağışlamak istiyorum", "tr"), { amount: 100, currency: "TRY", unsupported: true });
  assert.equal((parseMoney("€20 for the library", "en") as { currency: string }).currency, "EUR");
  assert.equal((parseMoney("£15", "en") as { currency: string }).currency, "GBP");
  assert.equal(parseMoney("help the library", "en"), null);
});

test("English 'education' picks the library, never the animal shelter", async () => {
  const { causeCategories } = await import("../lib/assistantIntent.ts");
  assert.deepEqual(causeCategories("$20 for education"), [1]);
  assert.deepEqual(causeCategories("help cats and dogs"), [3]);
  assert.deepEqual(causeCategories("I already gave, the content was good"), []);
});
