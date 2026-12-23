// Purchase orders, server side (see orderTypes.ts for the idea). The charity key anchors each
// order's hash in a Solana memo (whitedon:po:<sha256>:<id>) when it is placed. The supplier then
// confirms with its own wallet (a memo it signs, whitedon:po-confirm:<sha256>:<id>, checked on
// chain), or, with no wallet, with the one-time code the charity passed on (the charity's key then
// anchors whitedon:po-confirm-code:...). Orders live in the store; their proofs live on Solana.
import "server-only";
import { createHash, randomInt } from "node:crypto";
import { metaById } from "./catalog";
import { memoText } from "./memo";
import { anchorAs, checkWalletMemo } from "./memoServer";
import { getState, keys, loadKey } from "./server";
import { buildPoints, checkPrice } from "./priceIndex";
import { disasterFeed } from "./disasters";
import { quoteChecks } from "./priceRules";
import { store, update } from "./store";
import { SUPPLIERS } from "./suppliers";
import { orderRecord, type Order, type OrderLine, type Quote } from "./orderTypes";

const KEY = "orders";
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const codeHash = (id: string, code: string) => sha(`whitedon-po-code|${id}|${code.trim()}`);

export const listOrders = async () => (await store.get<Record<string, Order>>(KEY)) ?? {};
export const getOrder = async (id: string) => (await listOrders())[id];
async function put(o: Order) {
  await update<Record<string, Order>>(KEY, {}, (all) => void (all[o.id] = o));
  return o;
}

function newId(taken: Record<string, Order>) {
  const abc = "ABCDEFGHJKLMNPRSTUVYZ23456789";
  let id = "";
  do id = "PO-" + Array.from({ length: 5 }, () => abc[randomInt(abc.length)]).join("");
  while (taken[id]);
  return id;
}

export type NewOrder = { campaign: number; supplier: number; line: OrderLine; quotes?: Quote[]; quoteReason?: string };

/** Places an order: anchors its record's hash with the charity key and returns the one-time code (shown once). */
export async function createOrder(b: NewOrder) {
  const meta = metaById(Number(b.campaign));
  if (!meta) throw new Error("Unknown campaign.");
  const sup = SUPPLIERS[Number(b.supplier)];
  if (!sup) throw new Error("Choose a registered supplier.");
  const qty = Math.round(Number(b.line.qty));
  const unitPrice = Math.round(Number(b.line.unitPrice) * 100) / 100;
  const item = String(b.line.item ?? "").trim().slice(0, 60);
  const unit = String(b.line.unit ?? "piece").trim().slice(0, 20) || "piece";
  if (!item || !(qty > 0) || qty > 1_000_000 || !(unitPrice > 0) || unitPrice > 1_000_000) throw new Error("Enter the item, a quantity and a unit price.");
  const all = await listOrders();
  const id = newId(all);
  const total = Math.round(qty * unitPrice * 100) / 100;
  // Quotes: above the threshold, 2+ suppliers with files; a non-lowest pick needs a reason.
  const quotes: Quote[] = (Array.isArray(b.quotes) ? b.quotes : []).slice(0, 5).map((q) => {
    const s = SUPPLIERS[Number(q.supplier)];
    return { supplier: Number(q.supplier), supplierName: s?.name ?? "Unknown supplier", amount: Math.round(Number(q.amount) * 100) / 100, name: q.name ? String(q.name).slice(0, 80) : undefined, sha256: /^[0-9a-f]{64}$/.test(String(q.sha256 ?? "")) ? String(q.sha256) : undefined };
  }).filter((q) => SUPPLIERS[q.supplier] && q.amount > 0);
  const qc = quoteChecks(total, Number(b.supplier), quotes, b.quoteReason ?? "");
  if (!qc.ok) throw new Error(qc.errors.join(" "));
  // Price comparison with the platform's index (or the pre-disaster baseline).
  await disasterFeed().catch(() => null); // live disasters start a pre-disaster price baseline for their region
  const points = buildPoints(await getState().catch(() => null), Object.values(all));
  const price = checkPrice(points, item, unit, unitPrice, meta.id);
  const date = new Date().toISOString().slice(0, 10);
  const base = { id, campaign: meta.id, supplierKey: sup.key, vkn: sup.vkn, line: { item, unit, qty, unitPrice }, total, date };
  const record = orderRecord(base);
  const hash = sha(record);
  const anchorTx = await anchorAs(keys.org, memoText("po", hash, id));
  const quotesTx = quotes.length ? await anchorAs(keys.org, memoText("quotes", sha(quotes.map((q) => `${q.supplier}:${q.amount}:${q.sha256 ?? ""}`).join("|")), id)) : undefined;
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const order: Order = {
    ...base,
    supplier: Number(b.supplier),
    supplierName: sup.name,
    createdAt: Date.now(),
    record,
    hash,
    anchorTx,
    status: "open",
    codeHash: codeHash(id, code),
    codeTries: 0,
    quotes: quotes.length ? quotes : undefined,
    quoteReason: quotes.length && !qc.chosenIsLowest ? b.quoteReason?.trim().slice(0, 500) || undefined : undefined,
    quotesTx,
    price,
  };
  await put(order);
  return { order, code };
}

export const confirmText = (o: Pick<Order, "hash" | "id">) => memoText("po-confirm", o.hash, o.id);

async function open(id: string) {
  const o = await getOrder(String(id));
  if (!o) throw new Error("Order not found.");
  if (o.status === "cancelled") throw new Error("This order was cancelled.");
  if (o.confirm) throw new Error("This order is already confirmed.");
  return o;
}

/** Under the new rules (v6) only a desk-verified supplier confirms, in its own wallet: no one-time
 *  code relayed by the charity, no server-held supplier key. */
async function newRules(campaign: number) {
  const s = await getState();
  return { on: !!s.campaigns.find((c) => c.id === campaign)?.rules, suppliers: s.registry?.suppliers ?? [] };
}
const NEW_RULES_WALLET = "This campaign runs on the new rules: the supplier confirms in its own wallet (a verified supplier), not with a code the charity passes on.";

/** The supplier signed the confirm memo in its own wallet; check it on Solana. */
export async function confirmByWallet(id: string, sig: unknown) {
  const o = await open(id);
  const r = await newRules(o.campaign);
  if (r.on && !r.suppliers.some((x) => x.wallet === o.supplierKey && x.active))
    throw new Error("Under the new rules the supplier must be verified by the desk first (WhiteDon → Registry).");
  const m = await checkWalletMemo(sig, o.supplierKey, confirmText(o));
  o.confirm = { by: "wallet", at: m.at * 1000, tx: String(sig), signer: o.supplierKey };
  o.status = o.invoice ? o.status : "confirmed";
  return put(o);
}

/** No wallet: the one-time code the charity gave the supplier. Five tries. */
export async function confirmByCode(id: string, code: string) {
  const o = await open(id);
  if ((await newRules(o.campaign)).on) throw new Error(NEW_RULES_WALLET);
  if ((o.codeTries ?? 0) >= 5) throw new Error("Too many wrong codes. Ask the charity for a new order.");
  if (!o.codeHash || codeHash(o.id, String(code)) !== o.codeHash) {
    o.codeTries = (o.codeTries ?? 0) + 1;
    await put(o);
    throw new Error(`Wrong code (${5 - o.codeTries} tries left).`);
  }
  const tx = await anchorAs(keys.org, memoText("po-confirm-code", o.hash, o.id));
  o.confirm = { by: "code", at: Date.now(), tx, signer: keys.org.publicKey.toBase58() };
  o.status = o.invoice ? o.status : "confirmed";
  o.codeHash = undefined;
  return put(o);
}

/** Demo: confirm with the supplier's devnet key held by the server (same memo as its wallet would sign). */
export async function confirmDemo(id: string) {
  const o = await open(id);
  if ((await newRules(o.campaign)).on) throw new Error(NEW_RULES_WALLET);
  const kp = loadKey(`supplier-${o.supplier}`);
  const tx = await anchorAs(kp, confirmText(o));
  o.confirm = { by: "demo", at: Date.now(), tx, signer: kp.publicKey.toBase58() };
  o.status = o.invoice ? o.status : "confirmed";
  return put(o);
}

export async function cancelOrder(id: string, reason: string) {
  const o = await getOrder(String(id));
  if (!o) throw new Error("Order not found.");
  if (o.invoice) throw new Error("This order already has an invoice; withdraw the invoice instead.");
  if (o.status === "cancelled") throw new Error("Already cancelled.");
  const r = reason.trim().slice(0, 200);
  if (r.length < 5) throw new Error("Give a short reason.");
  const tx = await anchorAs(keys.org, memoText("po-cancel", sha(`${o.hash}|${r}`), o.id));
  o.cancel = { at: Date.now(), reason: r, tx };
  o.status = "cancelled";
  return put(o);
}

/** Before an invoice is submitted against an order: refuse what can never be right. */
export async function orderForInvoice(id: string, campaign: number) {
  const o = await getOrder(id);
  if (!o) throw new Error(`Purchase order ${id} not found.`);
  if (o.campaign !== campaign) throw new Error(`Purchase order ${id} is for another campaign.`);
  if (o.status === "cancelled") throw new Error(`Purchase order ${id} was cancelled.`);
  if (o.invoice) throw new Error(`Purchase order ${id} already has an invoice. One order, one invoice.`);
  return o;
}

export async function linkInvoice(id: string, invoice: string) {
  const o = await getOrder(id);
  if (!o) return;
  o.invoice = invoice;
  o.invoicedAt = Date.now();
  o.status = "invoiced";
  await put(o);
}
