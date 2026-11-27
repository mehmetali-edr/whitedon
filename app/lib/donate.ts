"use client";
// Builds the donate transaction in the browser; the user's wallet signs it.
import { AnchorProvider } from "@anchor-lang/core";
import { Connection, Keypair, PublicKey, Transaction } from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { MINT, campaignPda, donationPda, getProgram, toUnits, vaultPda } from "./chain";

export async function buildDonateTx(conn: Connection, donor: PublicKey, campaignId: number, amountUsd: number) {
  const readOnly = {
    publicKey: Keypair.generate().publicKey,
    signTransaction: async <T,>(t: T) => t,
    signAllTransactions: async <T,>(t: T[]) => t,
  };
  const program = getProgram(new AnchorProvider(conn, readOnly, {}));
  const campaign = campaignPda(campaignId);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const c: any = await program.account.campaign.fetch(campaign);
  const donorToken = getAssociatedTokenAddressSync(MINT, donor);
  const tx = new Transaction()
    .add(createAssociatedTokenAccountIdempotentInstruction(donor, donorToken, donor, MINT))
    .add(
      await program.methods
        .donate(toUnits(amountUsd))
        .accounts({
          donor,
          campaign,
          mint: MINT,
          vault: vaultPda(campaign),
          donorToken,
          donation: donationPda(campaign, c.donationCount.toNumber()),
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .instruction()
    );
  return tx;
}

export async function tokenBalance(conn: Connection, owner: PublicKey) {
  try {
    const r = await conn.getTokenAccountBalance(getAssociatedTokenAddressSync(MINT, owner));
    return Number(r.value.uiAmount ?? 0);
  } catch {
    return 0;
  }
}
