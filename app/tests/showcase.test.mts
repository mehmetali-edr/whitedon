// Public totals, archive, sample files: what may be shown as real, and what may not.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { ARCHIVE, CAMPAIGNS, LEAD_ID, SHOWCASE_IDS, campaignName, metaBySlug, registerCampaigns, registerTitles } from "../lib/catalog.ts";
import { isPublicId, publicTotals } from "../lib/publicTotals.ts";
import { SAMPLE_PHOTO, deliveryPhoto, invoiceFile } from "../lib/samples.ts";
import { cleanName } from "../lib/chain.ts";
import { sampleInvoicePdf } from "../lib/sampleInvoice.ts";
import { invoicesOf } from "../scripts/showcase-data.mts";

const c = (id: number, raised: number, spent: number) => ({ id, raised, spent }) as never;
const d = (campaign: number, donor: string, amount: number, kind = "gift") => ({ campaign, donor, amount, kind }) as never;
const i = (campaign: number, status: string, amount: number, aiHeld = false, withdrawn?: object) => ({ campaign, status, amount, aiHeld, withdrawn }) as never;

test("totals count the six showcase campaigns only", () => {
  const t = publicTotals({
    campaigns: [c(LEAD_ID, 100, 40), c(1, 5000, 100), c(19, 9000, 9000), c(1_500_000_000, 120, 108)],
    donations: [d(LEAD_ID, "a", 60), d(LEAD_ID, "a", 40, "zakat"), d(19, "b", 9000), d(1_500_000_000, "z", 120)],
    invoices: [i(LEAD_ID, "paid", 40), i(LEAD_ID, "vetoed", 70, true), i(LEAD_ID, "pending", 30, true), i(LEAD_ID, "pending", 5, true, {}), i(19, "vetoed", 900, true)],
  });
  assert.deepEqual([t.raised, t.spent, t.vault, t.donors, t.zakat, t.paidUsd, t.vetoedUsd, t.heldNow, t.flagged], [100, 40, 60, 1, 40, 40, 70, 1, 3]);
  assert.equal(publicTotals(null).raised, 0);
});

test("the archive and test runs are never public, and never read as a bare number", () => {
  for (const m of ARCHIVE) assert.ok(!isPublicId(m.id) && !CAMPAIGNS.some((x) => x.id === m.id) && metaBySlug(m.now));
  registerCampaigns([{ ...CAMPAIGNS[0], id: 1, slug: "x" }, { ...CAMPAIGNS[0], id: 40, slug: "agent-40" }]);
  assert.ok(CAMPAIGNS.some((x) => x.id === 40) && !CAMPAIGNS.some((x) => x.id === 1));
  registerCampaigns([]);
  assert.deepEqual(CAMPAIGNS.map((x) => x.id), SHOWCASE_IDS);
  registerTitles([{ id: 19, title: "Flash flood relief" }]);
  assert.equal(campaignName(19), "Flash flood relief (test run)");
  for (const id of [1, 18, 19, 777]) assert.doesNotMatch(campaignName(id), /#/);
});

test("the photo on chain is the hosted photo, and only our own files are linked", () => {
  assert.equal(createHash("sha256").update(fs.readFileSync("public" + SAMPLE_PHOTO.path)).digest("hex"), SAMPLE_PHOTO.sha256);
  assert.equal(deliveryPhoto(SAMPLE_PHOTO.sha256), SAMPLE_PHOTO.path);
  assert.equal(deliveryPhoto("00"), null);
  for (const uri of ["https://evil.example/a.pdf", "/samples/../x.pdf", "javascript:alert(1)", "sandbox:demo"]) assert.equal(invoiceFile({ uri }), null);
  for (const id of SHOWCASE_IDS) for (const x of invoicesOf(id)) assert.ok(fs.existsSync(`public${invoiceFile({ uri: `/samples/${x.file}.pdf` })}`));
});

test("a sample invoice is a PDF, repeatable for the same input and unique per run", () => {
  const v = { no: "S-1", date: "2026-12-25", supplier: "Test", supplierWallet: "w", buyer: "b", campaign: "c", line: { qty: 2, item: "Kit", unit: 18 } };
  const a = Buffer.from(sampleInvoicePdf({ ...v, run: "1" }));
  assert.equal(a.subarray(0, 4).toString(), "%PDF");
  assert.ok(a.equals(Buffer.from(sampleInvoicePdf({ ...v, run: "1" }))));
  assert.ok(!a.equals(Buffer.from(sampleInvoicePdf({ ...v, run: "2" }))));
});

test("old wallet tags are left out of names", () => {
  assert.equal(cleanName("Sandbox Hijyen Ltd 4kzH…ErVz"), "Sandbox Hijyen Ltd");
  assert.equal(cleanName("Test accountant (sample role)"), "Test accountant (sample role)");
});
