// Purchase orders, shared by the browser and the server. The flow that answers "how do you know it
// isn't an old receipt?": the charity places the order FIRST (its hash goes on Solana with a date),
// the supplier confirms it with its own wallet (or a one-time code), and only an invoice that
// matches an open, confirmed order (same supplier, same item, no more units, no higher price, dated
// on or after the order) passes without a hold. Payment goes straight to the supplier's wallet.

export type OrderLine = { item: string; unit: string; qty: number; unitPrice: number };
export type Quote = { supplier: number; supplierName: string; amount: number; name?: string; sha256?: string; anchorTx?: string };
export type OrderStatus = "open" | "confirmed" | "invoiced" | "delivered" | "paid" | "vetoed" | "cancelled";

export type Order = {
  id: string;
  campaign: number;
  /** Index into SUPPLIERS / chain-config suppliers. */
  supplier: number;
  supplierKey: string;
  supplierName: string;
  vkn: string;
  line: OrderLine;
  total: number;
  /** Order date, YYYY-MM-DD (the day it was anchored). */
  date: string;
  createdAt: number;
  /** The exact text whose SHA-256 the charity anchored. */
  record: string;
  hash: string;
  anchorTx: string;
  status: OrderStatus;
  confirm?: { by: "wallet" | "code" | "demo"; at: number; tx: string; signer: string };
  codeHash?: string;
  codeTries?: number;
  invoice?: string;
  invoicedAt?: number;
  /** Invoices the charity withdrew from this order (the order then takes a corrected one). */
  withdrawnInvoices?: string[];
  /** Supplier quotes collected before the order (required above the quote threshold). */
  quotes?: Quote[];
  /** Why a quote other than the lowest was picked (shown to the signers). */
  quoteReason?: string;
  /** One memo with the SHA-256 of the quote list (each quote's file hash and amount). */
  quotesTx?: string;
  /** Price comparison when the order was placed (see priceRules.ts). */
  price?: import("./priceRules").PriceCheck;
  cancel?: { at: number; reason: string; tx: string };
};

export const orderRecord = (o: Pick<Order, "id" | "campaign" | "supplierKey" | "vkn" | "line" | "total" | "date">) =>
  `whitedon-po|${o.id}|campaign:${o.campaign}|supplier:${o.supplierKey}|vkn:${o.vkn}|${o.line.qty} x ${o.line.item} (${o.line.unit}) @ ${o.line.unitPrice}|total:${o.total}|date:${o.date}`;

export const STATUS_TEXT: Record<OrderStatus, string> = {
  open: "Waiting for the supplier",
  confirmed: "Confirmed by the supplier",
  invoiced: "Invoiced, waiting for delivery",
  delivered: "Delivered, waiting for signers",
  paid: "Paid to the supplier",
  vetoed: "Vetoed",
  cancelled: "Cancelled",
};

/** Public view: never the one-time code's hash. */
export type PublicOrder = Omit<Order, "codeHash" | "codeTries">;
export const publicOrder = ({ codeHash: _c, codeTries: _t, ...o }: Order): PublicOrder => o;

/** The unit an item is sold in, read from its catalogue name ("Roof insulation (m²)" → m²). */
export function unitOf(name: string) {
  const m = name.match(/\(([^)]+)\)\s*$/);
  if (!m) return "piece";
  const u = m[1].trim();
  if (/^m²$|^m2$/i.test(u)) return "m²";
  const bag = u.match(/(\d+\s*kg)\s*bag/i);
  if (bag) return `${bag[1].replace(/\s+/g, " ")} bag`;
  return /person|week|oak/i.test(u) ? "piece" : u;
}

/** The steps an order goes through, for the timeline. */
export const ORDER_STEPS = ["Order on chain", "Supplier confirmed", "Invoice matched", "Delivery photo", "Paid to supplier"] as const;
export function stepOf(status: OrderStatus, confirmed: boolean) {
  if (status === "paid") return 5;
  if (status === "delivered") return 4;
  if (status === "invoiced" || status === "vetoed") return 3;
  return confirmed ? 2 : 1;
}
