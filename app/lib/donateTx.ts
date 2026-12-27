// Builds donate transactions; shared by the browser (wallet adapter) and the server
// (Solana Pay transaction requests and Blinks). The donor's wallet always signs.
// `reference` is an extra read-only key (Solana Pay) so the page can find the payment on chain.
import { AnchorProvider } from "@anchor-lang/core";
import { Connection, Keypair, PublicKey, Transaction } from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { campaignPda, donationPda, getProgram, toUnits, vaultPda } from "./chain";

export type Gift = { campaignId: number; amount: number };
/** Dollars needed per token mint (base58), set on the transaction for the preflight check. */
export type MintNeeds = Map<string, number>;
export const needsOf = (tx: Transaction): MintNeeds => ((tx as unknown as { whitedonNeeds?: MintNeeds }).whitedonNeeds ?? new Map());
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
export async function buildDonateTx(conn: Connection, donor: PublicKey, gifts: Gift[], kind: number = KIND.gift, reference?: PublicKey) {
  const merged = new Map<number, number>();
  for (const g of gifts) if (g.amount > 0) merged.set(g.campaignId, (merged.get(g.campaignId) ?? 0) + g.amount);
  if (!merged.size) throw new Error("Choose at least one amount");

  const program = readOnlyProgram(conn);
  const tx = new Transaction();
  const ids = [...merged.keys()];
  const campaigns = ids.map(campaignPda);
  const states = await program.account.campaign.fetchMultiple(campaigns);
  const needs: MintNeeds = new Map();
  for (let i = 0; i < ids.length; i++) {
    const campaign = campaigns[i];
    if (!states[i]) throw new Error(`Campaign #${ids[i]} is not on chain.`);
    // Each campaign's vault holds one token (Circle devnet USDC, or the older tUSD test token).
    const mint: PublicKey = states[i].mint;
    const donorToken = getAssociatedTokenAddressSync(mint, donor);
    if (!needs.has(mint.toBase58())) tx.add(createAssociatedTokenAccountIdempotentInstruction(donor, donorToken, donor, mint));
    needs.set(mint.toBase58(), (needs.get(mint.toBase58()) ?? 0) + merged.get(ids[i])!);
    tx.add(
      await program.methods
        .donate(toUnits(merged.get(ids[i])!), kind)
        .accounts({
          donor,
          campaign,
          mint,
          vault: vaultPda(campaign),
          donorToken,
          donation: donationPda(campaign, states[i].donationCount.toNumber()),
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .remainingAccounts(reference && i === 0 ? [{ pubkey: reference, isSigner: false, isWritable: false }] : [])
        .instruction()
    );
  }
  (tx as unknown as { whitedonNeeds: MintNeeds }).whitedonNeeds = needs;
  return tx;
}


/**
 * One transaction for a payment plan with zakat (kind 1) and gift (kind 0) lines, in any of the
 * campaigns' tokens: each donor token account is created once per mint (none is dropped when the
 * kinds or mints differ), and two lines to one campaign get consecutive donation records.
 */
export async function buildPlanTx(conn: Connection, donor: PublicKey, lines: { campaignId: number; amount: number; kind: number }[]) {
  const ls = lines.filter((l) => l.amount > 0);
  if (!ls.length) throw new Error("Choose at least one amount");
  const program = readOnlyProgram(conn);
  const ids = [...new Set(ls.map((l) => l.campaignId))];
  const pdas = ids.map(campaignPda);
  const states = await program.account.campaign.fetchMultiple(pdas);
  const tx = new Transaction();
  const needs: MintNeeds = new Map();
  const next = new Map<number, number>();
  for (const l of ls) {
    const i = ids.indexOf(l.campaignId);
    if (!states[i]) throw new Error(`Campaign #${l.campaignId} is not on chain.`);
    const campaign = pdas[i];
    const mint: PublicKey = states[i].mint;
    const donorToken = getAssociatedTokenAddressSync(mint, donor);
    if (!needs.has(mint.toBase58())) tx.add(createAssociatedTokenAccountIdempotentInstruction(donor, donorToken, donor, mint));
    needs.set(mint.toBase58(), Math.round(((needs.get(mint.toBase58()) ?? 0) + l.amount) * 100) / 100);
    const index = next.get(l.campaignId) ?? states[i].donationCount.toNumber();
    next.set(l.campaignId, index + 1);
    tx.add(
      await program.methods
        .donate(toUnits(l.amount), l.kind)
        .accounts({ donor, campaign, mint, vault: vaultPda(campaign), donorToken, donation: donationPda(campaign, index), tokenProgram: TOKEN_PROGRAM_ID })
        .instruction()
    );
  }
  (tx as unknown as { whitedonNeeds: MintNeeds }).whitedonNeeds = needs;
  return tx;
}
