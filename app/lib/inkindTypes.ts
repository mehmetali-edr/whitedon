// In-kind giving: shared types and item helpers for browser and server.
import prices from "./prices.json";

export type Need = { campaign: number; item: string; target: number; received: number };
export type ShipStatus = "pledged" | "shipped" | "received";
export type Shipment = {
  code: string;
  /** The donor's Solana address (the wallet that pledged). */
  donor: string;
  campaign: number;
  item: string;
  qty: number;
  status: ShipStatus;
  createdAt: number;
  tracking?: string;
  shippedAt?: number;
  receivedQty?: number;
  condition?: "ok" | "damaged";
  receivedAt?: number;
  /** Proof: the charity key signs a Solana memo tx (whitedon:inkind-receipt:<sha256 of the record>). */
  memoTx?: string;
  recordHash?: string;
  /** Units over the need when it arrived. */
  surplus?: number;
  /** Surplus moved on to another campaign (also signed by the charity). */
  redirect?: { to: number; qty: number; at: number; memoTx?: string; recordHash?: string };
  /** The giver's own invoice or shipping receipt: only its fingerprint is kept (the file stays with the giver), put on Solana. */
  giverProof?: { kind: "invoice" | "shipping"; sha256: string; at: number; memoTx?: string };
  /** The depot's photo of the parcel as it arrived (no people, no addresses); its fingerprint is put on Solana. */
  depotPhoto?: { sha256: string; at: number; memoTx?: string };
  /** Auditor notes at pledge and at receipt. */
  notes: string[];
};
export type InkindState = { needs: Need[]; shipments: Shipment[] };

export const ITEMS = prices.items;
/** Rough market value in test dollars (middle of the fair range). */
export const itemValue = (name: string, qty: number) => {
  const p = ITEMS.find((x) => x.name === name);
  return p ? ((p.min + p.max) / 2) * qty : 0;
};

/** Units still needed, counting what is already on the way. */
export function remaining(s: { needs: Need[]; shipments: { campaign: number; item: string; qty: number; status: ShipStatus }[] }, campaign: number, item: string) {
  const n = s.needs.find((x) => x.campaign === campaign && x.item === item);
  if (!n) return 0;
  const onTheWay = s.shipments.filter((x) => x.campaign === campaign && x.item === item && x.status !== "received").reduce((a, x) => a + x.qty, 0);
  return Math.max(0, n.target - n.received - onTheWay);
}

export const STATUS_LABEL: Record<ShipStatus, string> = { pledged: "Pledged", shipped: "Shipped", received: "Received" };

/** The exact record the charity's signature covers (its sha256 goes into the memo). */
export const receiptRecord = (r: { code: string; campaign: number; item: string; qty: number; condition: string }) =>
  `whitedon-inkind-receipt|${r.code}|campaign:${r.campaign}|${r.qty} x ${r.item}|${r.condition}`;
export const redirectRecord = (r: { code: string; from: number; to: number; item: string; qty: number }) =>
  `whitedon-inkind-redirect|${r.code}|${r.qty} x ${r.item}|campaign:${r.from}->campaign:${r.to}`;
