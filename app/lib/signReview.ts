"use client";
// A signer approves or vetoes in their own wallet: the server builds the transaction (and checks
// the off-chain rules), the wallet signs and sends it.
import { Connection, PublicKey, Transaction } from "@solana/web3.js";
import type { WalletContextState } from "@solana/wallet-adapter-react";
import { confirmTx } from "./chain";

export async function signReview(
  conn: Connection,
  wallet: Pick<WalletContextState, "sendTransaction"> & { publicKey: PublicKey | null },
  invoice: string,
  action: "approve" | "veto"
) {
  if (!wallet.publicKey) throw new Error("Connect your signer wallet first.");
  const r = await fetch("/api/sign", { method: "POST", body: JSON.stringify({ invoice, signer: wallet.publicKey.toBase58(), action }) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error);
  const tx = Transaction.from(Buffer.from(j.transaction, "base64"));
  const sig = await wallet.sendTransaction(tx, conn);
  await confirmTx(conn, sig);
  return { sig, paid: !!j.paid as boolean };
}
