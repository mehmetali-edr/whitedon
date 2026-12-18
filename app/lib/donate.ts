"use client";
// Builds donate transactions in the browser; the user's wallet signs them.
import { Connection, PublicKey, Transaction, VersionedTransaction } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { MINT } from "./chain";
export { buildDonateTx, KIND, type Gift } from "./donateTx";

/**
 * Checks a donate transaction before the wallet sees it, so the donor gets a
 * plain reason instead of Phantom's "could not be simulated" warning.
 * Returns null when it is safe to send.
 */
export async function preflight(conn: Connection, tx: Transaction, payer: PublicKey, needUsd: number): Promise<{ reason: string; faucet?: boolean } | null> {
  const [sol, usdBal] = await Promise.all([conn.getBalance(payer), tokenBalance(conn, payer)]);
  if (sol < 3_000_000) return { reason: "Your wallet needs a little devnet SOL for network fees.", faucet: true };
  if (usdBal + 1e-9 < needUsd)
    return { reason: `You have $${usdBal.toFixed(2)} in test dollars and this gift needs $${needUsd.toFixed(2)}.`, faucet: true };
  tx.feePayer = payer;
  tx.recentBlockhash = (await conn.getLatestBlockhash()).blockhash;
  const sim = await conn.simulateTransaction(new VersionedTransaction(tx.compileMessage()), { sigVerify: false, replaceRecentBlockhash: true });
  if (sim.value.err) {
    const logs = (sim.value.logs ?? []).join("\n");
    const m = logs.match(/Error Message: ([^.\n]+)/);
    return { reason: m ? m[1] + "." : "The transaction would fail on devnet. Please refresh the page and try again." };
  }
  return null;
}

export async function tokenBalance(conn: Connection, owner: PublicKey) {
  try {
    const r = await conn.getTokenAccountBalance(getAssociatedTokenAddressSync(MINT, owner));
    return Number(r.value.uiAmount ?? 0);
  } catch {
    return 0;
  }
}
