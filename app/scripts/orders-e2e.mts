// Purchase-order flow end to end against a running server (default http://localhost:3201), on devnet:
// order → supplier confirms (code / demo key) → an old-dated invoice is held → a matching invoice
// passes → approval refused without a delivery photo → photo → two approvals pay the supplier.
// Run: npx tsx scripts/orders-e2e.mts [baseUrl]
import { localKey, signInAs } from "./signin.mts";
import { Connection, Transaction } from "@solana/web3.js";
import { randomBytes } from "node:crypto";

const BASE = process.argv[2] ?? "http://localhost:3201";
const { cookie } = await signInAs(BASE, localKey("org"));
const ok = (c: unknown, m: string) => {
  if (!c) throw new Error("FAIL: " + m);
  console.log("ok  " + m);
};
async function post(path: string, body: unknown) {
  const r = await fetch(BASE + path, { method: "POST", headers: { cookie }, body: body instanceof FormData ? body : JSON.stringify(body) });
  const j = await r.json();
  return { ok: r.ok, ...j };
}
const today = new Date().toISOString().slice(0, 10);
// A fresh quantity each run, so the AI Auditor does not (rightly) flag a repeat of an earlier test invoice.
const Q = 20 + Math.floor(Math.random() * 60), Q2 = Q + 7;
const line = { item: "Hygiene kit", unit: "piece", qty: Q, unitPrice: 17 };

// 1. Two orders: one confirmed by code, one by the supplier's (demo) key.
const a = await post("/api/orders", { action: "create", campaign: 1, supplier: 0, line });
ok(a.ok && /^\d{6}$/.test(a.code) && a.order.anchorTx, `order ${a.order?.id} anchored, one-time code issued`);
const wrong = await post("/api/orders", { action: "confirm-code", id: a.order.id, code: a.code === "000000" ? "111111" : "000000" });
ok(!wrong.ok && /Wrong code/.test(wrong.error), "wrong code refused");
const byCode = await post("/api/orders", { action: "confirm-code", id: a.order.id, code: a.code });
ok(byCode.ok && byCode.order.confirm?.by === "code", "confirmed with the one-time code");
const b = await post("/api/orders", { action: "create", campaign: 1, supplier: 1, line: { ...line, qty: Q2 } });
const demo = await post("/api/orders", { action: "confirm-demo", id: b.order.id });
ok(demo.ok && demo.order.confirm?.by === "demo", "second order confirmed with the supplier's key");

// 2. An invoice dated before its order: held (old receipt).
const old = await post("/api/invoice", { campaign: 1, qty: Q2, item: "Hygiene kit", unit: 17, invoiceNo: "ADF-" + randomBytes(3).toString("hex"), vkn: b.order.vkn, date: "2026-01-15", order: b.order.id });
ok(old.ok && old.note?.hold, `old-dated invoice held: ${old.note?.verdict}`);
const again = await post("/api/invoice", { campaign: 1, qty: Q2, item: "Hygiene kit", unit: 17, invoiceNo: "X", date: today, order: b.order.id });
ok(!again.ok && /already has an invoice/.test(again.error), "second invoice on the same order refused");

// 3. A matching invoice passes; approval waits for the delivery photo; then the supplier is paid.
const good = await post("/api/invoice", { campaign: 1, qty: Q, item: "Hygiene kit", unit: 17, invoiceNo: "KSL-" + randomBytes(3).toString("hex"), vkn: a.order.vkn, date: today, order: a.order.id, supplier: 2 });
ok(good.ok && good.note && !good.note.hold, `matching invoice not held (risk ${good.note?.score})`);
const st = await fetch(BASE + "/api/state").then((r) => r.json());
const inv = st.invoices.find((i: { pda: string }) => i.pda === good.invoice);
ok(inv && inv.payee === a.order.supplierKey, "invoice pays the supplier on the order, not the one on the form");
const early = await signAs(0, good.invoice);
ok(!early.ok && /delivery photo/.test(early.error), "approval refused before the delivery photo");

const png = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), randomBytes(64)]);
const fd = new FormData();
fd.append("invoice", good.invoice);
fd.append("file", new Blob([png], { type: "image/png" }), "delivery.png");
fd.append("takenAt", String(Date.now()));
const photo = await post("/api/evidence", fd);
ok(photo.ok && photo.evidence.anchorTx, "delivery photo anchored");
const s0 = await signAs(0, good.invoice);
ok(s0.ok, "first approval");
const s1 = await signAs(1, good.invoice);
ok(s1.ok && s1.paid, "second approval paid the supplier");
await new Promise((r) => setTimeout(r, 6000)); // the server caches chain state for a few seconds
const view = await fetch(BASE + "/api/orders?id=" + a.order.id).then((r) => r.json());
ok(view.orders[0].status === "paid", "order shows paid");
console.log("all passed", { orders: [a.order.id, b.order.id], paid: good.invoice, held: old.invoice });

/** A signer approves in its own key (built by /api/sign, signed and sent here). */
async function signAs(i: number, invoice: string) {
  const k = localKey("signer-" + i);
  const r = await fetch(BASE + "/api/sign", { method: "POST", body: JSON.stringify({ invoice, signer: k.publicKey.toBase58(), action: "approve" }) });
  const j = await r.json();
  if (!r.ok) return { ok: false, ...j };
  const conn = new Connection("https://api.devnet.solana.com", "confirmed");
  const tx = Transaction.from(Buffer.from(j.transaction, "base64"));
  tx.partialSign(k);
  const sig = await conn.sendRawTransaction(tx.serialize());
  await conn.confirmTransaction(sig, "confirmed");
  return { ok: true, sig, paid: j.paid };
}
