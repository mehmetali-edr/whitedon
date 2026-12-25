// Fills a fresh store with a small, realistic showcase through the real APIs (every step signed
// on devnet): four purchase orders in different states and a few in-kind shipments.
// Run: npx tsx scripts/seed-showcase.mts [baseUrl]
import { localKey, signInAs } from "./signin.mts";
import { Connection, Transaction } from "@solana/web3.js";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import sharp from "sharp";
import { Keypair } from "@solana/web3.js";

const BASE = process.argv[2] ?? "http://localhost:3201";
const { cookie } = await signInAs(BASE, localKey("org"));
const step = (c: unknown, m: string, extra?: unknown) => {
  if (!c) throw new Error("FAIL: " + m + " " + JSON.stringify(extra ?? ""));
  console.log("ok  " + m);
};
async function post(path: string, body: unknown) {
  const r = await fetch(BASE + path, { method: "POST", headers: { cookie }, body: body instanceof FormData ? body : JSON.stringify(body) });
  const j = await r.json();
  return { ok: r.ok, ...j };
}
const today = new Date().toISOString().slice(0, 10);
const h = () => randomBytes(32).toString("hex");
const addr = (n: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(`../.keys/${n}.json`, "utf8")))).publicKey.toBase58();

/** A simple drawn "delivery photo": boxes on a pallet with the depot's label. Marked as a demo picture. */
async function deliveryPhoto(title: string, sub: string) {
  const boxes = Array.from({ length: 12 }, (_, i) => {
    const x = 90 + (i % 4) * 150, y = 330 - Math.floor(i / 4) * 105;
    return `<rect x="${x}" y="${y}" width="140" height="100" rx="6" fill="#c8915a" stroke="#8a5a2e" stroke-width="3"/><path d="M${x} ${y + 30}h140" stroke="#8a5a2e" stroke-width="3"/><rect x="${x + 50}" y="${y + 45}" width="40" height="22" fill="#f4e6cf"/>`;
  }).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="560">
    <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5b4a42"/><stop offset="1" stop-color="#2f2522"/></linearGradient></defs>
    <rect width="800" height="560" fill="url(#g)"/><rect y="440" width="800" height="120" fill="#6d6058"/>
    <rect x="70" y="432" width="640" height="22" fill="#a77b4f"/>${boxes}
    <rect x="0" y="0" width="800" height="58" fill="rgba(0,0,0,0.45)"/>
    <text x="24" y="37" font-family="Arial" font-size="24" font-weight="700" fill="#f3c98a">${title}</text>
    <text x="24" y="530" font-family="Arial" font-size="18" fill="#f4e6cf">${sub} · ${today} · demo photo</text></svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 82 }).toBuffer();
}

// ---------- 1. Paid end to end: Kestovar hygiene kits ----------
const kits = { item: "Hygiene kit", unit: "piece", qty: 48, unitPrice: 18.25 };
const A = await post("/api/orders", { action: "create", campaign: 1, supplier: 0, line: kits });
step(A.ok, `order ${A.order?.id} (hygiene kits, Kestovar) on chain`, A);
const Ac = await post("/api/orders", { action: "confirm-code", id: A.order.id, code: A.code });
step(Ac.ok, "supplier confirmed with the one-time code", Ac);
const Ai = await post("/api/invoice", { campaign: 1, qty: 48, item: "Hygiene kit", unit: 18.25, invoiceNo: "KZY-2026-" + randomBytes(2).toString("hex").toUpperCase(), vkn: A.order.vkn, date: today, order: A.order.id });
step(Ai.ok && Ai.note && !Ai.note.hold, `matching invoice passed (risk ${Ai.note?.score})`, Ai);
const fd = new FormData();
fd.append("invoice", Ai.invoice);
fd.append("file", new Blob([new Uint8Array(await deliveryPhoto("48 hygiene kits · Kestovar depot", "Received and counted"))], { type: "image/jpeg" }), "delivery-kestovar.jpg");
fd.append("takenAt", String(Date.now()));
const Ap = await post("/api/evidence", fd);
step(Ap.ok, "delivery photo anchored", Ap);
const s0 = await signAs(0, Ai.invoice);
const s1 = await signAs(1, Ai.invoice);
step(s0.ok && s1.ok && s1.paid, "two signers approved, supplier paid", { s0, s1 });

// ---------- 2. Old receipt: library bookshelves ----------
const shelves = { item: "Bookshelf (oak)", unit: "piece", qty: 5, unitPrice: 146 };
const B = await post("/api/orders", { action: "create", campaign: 2, supplier: 1, line: shelves });
step(B.ok, `order ${B.order?.id} (bookshelves, library) on chain`, B);
step((await post("/api/orders", { action: "confirm-demo", id: B.order.id })).ok, "supplier confirmed with its key");
const Bi = await post("/api/invoice", { campaign: 2, qty: 5, item: "Bookshelf (oak)", unit: 146, invoiceNo: "MBL-2026-0412", vkn: B.order.vkn, date: "2026-04-12", order: B.order.id });
step(Bi.ok && Bi.note?.hold, `invoice dated before the order held: ${Bi.note?.verdict}`, Bi);

// ---------- 3. Price far above the index: shelter blankets with quotes ----------
const blankets = { item: "Thermal blanket", unit: "piece", qty: 140, unitPrice: 30 };
const quotes = [
  { supplier: 1, amount: 4200, sha256: h(), name: "quote-anadolu-tekstil.pdf" },
  { supplier: 2, amount: 4480, sha256: h(), name: "quote-ege-kamp.pdf" },
];
const C = await post("/api/orders", { action: "create", campaign: 4, supplier: 1, line: blankets, quotes });
step(C.ok && C.order.quotesTx, `order ${C.order?.id} (blankets, shelter) with 2 quotes on chain; price ${C.order?.price?.level}`, C);
step((await post("/api/orders", { action: "confirm-demo", id: C.order.id })).ok, "supplier confirmed with its key");
const Ci = await post("/api/invoice", { campaign: 4, qty: 140, item: "Thermal blanket", unit: 30, invoiceNo: "ANT-2026-" + randomBytes(2).toString("hex").toUpperCase(), vkn: C.order.vkn, date: today, order: C.order.id });
step(Ci.ok && Ci.note?.hold, `invoice at +${Math.round(C.order?.price?.overPct ?? 0)}% over the index held: ${Ci.note?.verdict}`, Ci);

// ---------- 4. Open: roof tiles waiting for the supplier ----------
const tiles = { item: "Roof tile bundle", unit: "piece", qty: 90, unitPrice: 21.5 };
const D = await post("/api/orders", { action: "create", campaign: 3, supplier: 2, line: tiles });
step(D.ok, `order ${D.order?.id} (roof tiles, mosque) waiting for the supplier`, D);

// ---------- In-kind ----------
const p1 = await post("/api/inkind", { action: "pledge", address: addr("donor-0"), campaign: 1, item: "Thermal blanket", qty: 20 });
step(p1.ok, `pledge ${p1.shipment?.code}: 20 blankets to Kestovar`, p1);
step((await post("/api/inkind", { action: "ship", address: addr("donor-0"), code: p1.shipment.code, tracking: "YK-" + randomBytes(3).toString("hex").toUpperCase() })).ok, "marked shipped");
const r1 = await post("/api/inkind", { action: "receive", code: p1.shipment.code, qty: 35, condition: "ok" });
step(r1.ok && r1.surplus > 0, `depot counted 35, surplus ${r1.surplus}`, r1);
const rd = await post("/api/inkind", { action: "redirect", code: p1.shipment.code, to: 4 });
step(rd.ok, "surplus moved to the animal shelter", rd);

const p2 = await post("/api/inkind", { action: "pledge", address: addr("donor-1"), campaign: 2, item: "Children's book", qty: 150 });
step(p2.ok, `pledge ${p2.shipment?.code}: 150 books to the library`, p2);
step((await post("/api/inkind", { action: "ship", address: addr("donor-1"), code: p2.shipment.code, tracking: "ARS-" + randomBytes(3).toString("hex").toUpperCase() })).ok, "books on the way");
const p3 = await post("/api/inkind", { action: "pledge", address: addr("donor-4"), campaign: 4, item: "Pet food (15 kg bag)", qty: 25 });
step(p3.ok, `pledge ${p3.shipment?.code}: 25 bags of pet food`, p3);

console.log("seeded", { paid: A.order.id, old: B.order.id, price: C.order.id, open: D.order.id, inkind: [p1.shipment.code, p2.shipment.code, p3.shipment.code] });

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
