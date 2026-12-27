"use client";
// Builds donate transactions in the browser; the user's wallet signs them.
import { Connection, PublicKey, Transaction, VersionedTransaction } from "@solana/web3.js";
import { MINT, isUsdc } from "./chain";
import { needsOf } from "./donateTx";
import { tokenBalanceOf } from "./tokenBalance";
export { buildDonateTx, buildPlanTx, KIND, type Gift } from "./donateTx";

/**
 * Checks a donate transaction before the wallet sees it, so the donor gets a
 * plain reason instead of Phantom's "could not be simulated" warning.
 * Returns null when it is safe to send.
 */
export async function preflight(conn: Connection, tx: Transaction, payer: PublicKey, needUsd: number): Promise<{ reason: string; faucet?: boolean; usdc?: boolean } | null> {
  const needs = needsOf(tx);
  if (!needs.size) needs.set(MINT.toBase58(), needUsd);
  const sol = await conn.getBalance(payer);
  if (sol < 3_000_000) return { reason: "Your wallet needs a little devnet SOL for network fees.", faucet: true };
  for (const [mint, need] of needs) {
    const have = await tokenBalanceOf(conn, payer, mint);
    if (have + 1e-9 >= need) continue;
    if (isUsdc(mint))
      return { reason: `You have $${have.toFixed(2)} in devnet USDC and this gift needs $${need.toFixed(2)}. Get free test USDC at faucet.circle.com (choose Solana Devnet).`, usdc: true };
    return { reason: `You have $${have.toFixed(2)} in test dollars and this gift needs $${need.toFixed(2)}.`, faucet: true };
  }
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

export async function tokenBalance(conn: Connection, owner: PublicKey, mint: PublicKey | string = MINT) {
  return tokenBalanceOf(conn, owner, mint);
}
