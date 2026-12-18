"use client";
// Sends a memo transaction from the visitor's own wallet (Phantom etc.) and waits for it.
import { Transaction, type Connection, type PublicKey } from "@solana/web3.js";
import type { WalletContextState } from "@solana/wallet-adapter-react";
import { confirmTx } from "./chain";
import { memoIx } from "./memo";

export async function sendMemo(conn: Connection, wallet: Pick<WalletContextState, "sendTransaction"> & { publicKey: PublicKey | null }, text: string) {
  if (!wallet.publicKey) throw new Error("Connect your wallet first.");
  const tx = new Transaction().add(memoIx(wallet.publicKey, text));
  tx.feePayer = wallet.publicKey;
  tx.recentBlockhash = (await conn.getLatestBlockhash()).blockhash;
  if ((await conn.getBalance(wallet.publicKey)) < 10_000) throw new Error("Your wallet needs a little devnet SOL for the network fee. Use “Get test dollars” first.");
  const sig = await wallet.sendTransaction(tx, conn);
  await confirmTx(conn, sig);
  return sig;
}
