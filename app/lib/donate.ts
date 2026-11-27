"use client";
// Builds donate transactions in the browser; the user's wallet signs them.
import { AnchorProvider } from "@anchor-lang/core";
import { Connection, Keypair, PublicKey, Transaction, VersionedTransaction } from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { MINT, campaignPda, donationPda, getProgram, toUnits, vaultPda } from "./chain";

export type Gift = { campaignId: number; amount: number };
export const KIND = { gift: 0, zakat: 1 } as const;

function readOnlyProgram(conn: Connection) {
  const wallet = {
    publicKey: Keypair.generate().publicKey,
    signTransaction: async <T,>(t: T) => t,
    signAllTransactions: async <T,>(t: T[]) => t,
  };
  return getProgram(new AnchorProvider(conn, wallet, {}));
}

/** One transaction, one wallet approval, one receipt per campaign. */
export async function buildDonateTx(conn: Connection, donor: PublicKey, gifts: Gift[], kind: number = KIND.gift) {
  const merged = new Map<number, number>();
  for (const g of gifts) if (g.amount > 0) merged.set(g.campaignId, (merged.get(g.campaignId) ?? 0) + g.amount);
  if (!merged.size) throw new Error("Choose at least one amount");

  const program = readOnlyProgram(conn);
  const donorToken = getAssociatedTokenAddressSync(MINT, donor);
  const tx = new Transaction().add(createAssociatedTokenAccountIdempotentInstruction(donor, donorToken, donor, MINT));
  const ids = [...merged.keys()];
  const campaigns = ids.map(campaignPda);
  const states = await program.account.campaign.fetchMultiple(campaigns);
  for (let i = 0; i < ids.length; i++) {
    const campaign = campaigns[i];
    tx.add(
      await program.methods
        .donate(toUnits(merged.get(ids[i])!), kind)
        .accounts({
          donor,
          campaign,
          mint: MINT,
          vault: vaultPda(campaign),
          donorToken,
          donation: donationPda(campaign, states[i].donationCount.toNumber()),
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .instruction()
    );
  }
  return tx;
}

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
