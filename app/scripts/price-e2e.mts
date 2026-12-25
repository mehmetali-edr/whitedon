// Price reference end to end against a running server (default http://localhost:3201), on devnet:
// a large order needs quotes, a non-lowest pick needs a reason, a Kestovar tent priced at today's
// surge is compared with the pre-disaster baseline, and a far-too-high invoice is held.
// Run: npx tsx scripts/price-e2e.mts [baseUrl]
import { localKey, signInAs } from "./signin.mts";
import { Connection, Transaction } from "@solana/web3.js";
import { randomBytes } from "node:crypto";

const BASE = process.argv[2] ?? "http://localhost:3201";
const { cookie } = await signInAs(BASE, localKey("org"));
const ok = (c: unknown, m: string) => {
  if (!c) throw new Error("FAIL: " + m);
  console.log("ok  " + m);
};
const post = async (path: string, body: unknown) => {
  const r = await fetch(BASE + path, { method: "POST", headers: { cookie }, body: JSON.stringify(body) });
  return { ok: r.ok, ...(await r.json()) };
};
const h = () => randomBytes(32).toString("hex");
const tent = { item: "Family tent (4-person)", unit: "piece", qty: 20, unitPrice: 250 };

const idx = await fetch(BASE + "/api/prices").then((r) => r.json());
const row = idx.rows.find((r: { item: string }) => r.item === "Family tent (4-person)");
ok(row && row.seedCount > 0 && row.baselines.length === 1, `index has tents: median $${row?.median}, baseline $${row?.baselines[0]?.baseline} → surge $${row?.baselines[0]?.surge}`);

const cmp = await fetch(BASE + "/api/prices?item=tent&unit=piece&price=250&campaign=1&estimate=0").then((r) => r.json());
ok(cmp.check.basis === "pre-disaster baseline" && cmp.check.level !== "ok", `Kestovar tent at $250 judged against the baseline: ${cmp.check.level}, +${Math.round(cmp.check.overPct)}%`);
const far = await fetch(BASE + "/api/prices?item=tent&unit=piece&price=250&campaign=4&estimate=0").then((r) => r.json());
ok(far.check.basis === "index", "Marrowick campaign uses the normal index");

const none = await post("/api/orders", { action: "create", campaign: 1, supplier: 2, line: tent });
ok(!none.ok && /quotes/.test(none.error), "a $5,000 order without quotes is refused");
const quotes = [
  { supplier: 2, amount: 5000, sha256: h(), name: "ege.pdf" },
  { supplier: 0, amount: 4600, sha256: h(), name: "kuzey.pdf" },
];
const noReason = await post("/api/orders", { action: "create", campaign: 1, supplier: 2, line: tent, quotes });
ok(!noReason.ok && /not the lowest/.test(noReason.error), "picking a non-lowest quote without a reason is refused");
const reason = "Ege can deliver 20 tents tomorrow; Kuzey needs three weeks and families are outside now.";
const made = await post("/api/orders", { action: "create", campaign: 1, supplier: 2, line: tent, quotes, quoteReason: reason });
ok(made.ok && made.order.quotesTx && made.order.quoteReason === reason && made.order.price.basis === "pre-disaster baseline", `order ${made.order?.id}: quotes on chain, reason kept, price ${made.order?.price.level}`);
await post("/api/orders", { action: "confirm-demo", id: made.order.id });

// An invoice at the order's price: flagged by the index (not held on price alone).
const inv = await post("/api/invoice", { campaign: 1, qty: 20, item: "Family tent (4-person)", unit: 250, invoiceNo: "EGE-" + randomBytes(3).toString("hex"), vkn: made.order.vkn, date: new Date().toISOString().slice(0, 10), order: made.order.id });
ok(inv.ok && inv.note.reasons.some((r: string) => /Price index/.test(r) || /pre-disaster|baseline/i.test(r)), `invoice carries the price comparison (risk ${inv.note?.score}, hold ${inv.note?.hold})`);

// A wildly inflated blanket invoice without an order: held by the index.
const blank = await post("/api/invoice", { campaign: 4, qty: 10, item: "Thermal blanket", unit: 45, invoiceNo: "X-" + randomBytes(3).toString("hex"), date: new Date().toISOString().slice(0, 10) });
ok(blank.ok && blank.note.hold, `blanket at $45 (median ~$16) held: ${blank.note?.verdict}`);

// Clean up: the charity withdraws the two test invoices with a reason.
for (const x of [inv.invoice, blank.invoice]) {
  const w = await post("/api/withdraw", { invoice: x, reason: "Test invoice from the price-check script; not a real purchase." });
  ok(w.ok, "withdrew test invoice " + x.slice(0, 6));
}
console.log("all passed");
