"use client";
// The charity's side of its own campaign: post an invoice, withdraw one, or add a delivery photo, each
// signed in the charity's wallet. The server only prepares what is signed and checks it on Solana after.
import { Transaction, type Connection, type PublicKey } from "@solana/web3.js";
import type { WalletContextState } from "@solana/wallet-adapter-react";
import { confirmTx, short, type AuditNote } from "./chain";
import { sha256File } from "./memo";
import { sendMemo } from "./walletMemo";

type W = Pick<WalletContextState, "sendTransaction"> & { publicKey: PublicKey | null };
async function post<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: "POST", body: body instanceof FormData ? body : JSON.stringify(body) });
  const j = await r.json().catch(() => ({ error: r.status === 413 ? "The file is too large." : "The server did not answer. Try again." }));
  if (!r.ok) throw new Error(j.error || "Request failed");
  return j as T;
}
function mustBe(w: W, authority: string) {
  if (w.publicKey?.toBase58() !== authority) throw new Error(`Connect the wallet that runs this campaign (${short(authority)}).`);
}

export type OwnInvoice = { campaign: number; payee: string; qty: number; item: string; unit: number; invoiceNo: string; date: string; ettn: string; asnaf?: number };

/** Sends the file whose fingerprint is already on Solana; the AI Auditor then reads it. */
export function attachFile(invoice: string, file: File, words: { invoiceNo?: string; date?: string; ettn?: string } = {}) {
  const fd = new FormData();
  fd.append("invoice", invoice);
  for (const [k, v] of Object.entries(words)) if (v) fd.append(k, v);
  fd.append("file", file);
  return post<{ sha256: string; note: AuditNote | null }>("/api/charity-invoice", fd);
}

/** Tags an invoice already on Solana with an asnaf class, signed in the charity's wallet. */
export async function tagInvoice(conn: Connection, wallet: W, authority: string, invoice: string, asnaf: number) {
  mustBe(wallet, authority);
  const b = await post<{ transaction: string }>("/api/charity-invoice", { action: "tag", invoice, asnaf });
  const sig = await wallet.sendTransaction(Transaction.from(Buffer.from(b.transaction, "base64")), conn);
  await confirmTx(conn, sig);
  return sig;
}

export async function postInvoice(conn: Connection, wallet: W, authority: string, f: OwnInvoice, file: File, onStep: (s: string) => void) {
  mustBe(wallet, authority);
  onStep("Checking the invoice…");
  const b = await post<{ invoice: string; transaction: string }>("/api/charity-invoice", { action: "build", campaign: f.campaign, payee: f.payee, qty: f.qty, item: f.item, unit: f.unit, sha256: await sha256File(file), ...(f.asnaf ? { asnaf: f.asnaf } : {}) });
  onStep("Waiting for your wallet…");
  const sig = await wallet.sendTransaction(Transaction.from(Buffer.from(b.transaction, "base64")), conn);
  await confirmTx(conn, sig);
  onStep("On Solana. The AI Auditor is reading the file…");
  try {
    return { sig, ...(await attachFile(b.invoice, file, f)) };
  } catch (e) {
    throw new Error(`The invoice is on Solana, but its file did not reach the AI Auditor (${(e as Error).message}). Use “Attach the invoice file” on the invoice.`);
  }
}

export async function withdrawOwn(conn: Connection, wallet: W, authority: string, invoice: string, reason: string) {
  mustBe(wallet, authority);
  const { memo } = await post<{ memo: string }>("/api/withdraw", { invoice, reason });
  return post<{ withdrawn: { tx: string } }>("/api/withdraw", { invoice, reason, sig: await sendMemo(conn, wallet, memo) });
}

export async function photoOwn(conn: Connection, wallet: W, authority: string, fd: FormData) {
  mustBe(wallet, authority);
  const { memo } = await post<{ memo: string }>("/api/evidence", fd);
  fd.set("sig", await sendMemo(conn, wallet, memo));
  return post<{ evidence: { anchorTx: string } }>("/api/evidence", fd);
}
