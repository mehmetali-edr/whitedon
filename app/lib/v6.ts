"use client";
// v6 "new rules" actions, signed in the user's own wallet (Phantom, or a sandbox key): apply to a
// registry, verify as the desk, adopt the new rules, accept the independent seat, and confirm a
// delivery as a witness. Nothing here goes through the server.
import { AnchorProvider } from "@anchor-lang/core";
import { Connection, PublicKey, SystemProgram, Transaction, type TransactionInstruction } from "@solana/web3.js";
import type { WalletContextState } from "@solana/wallet-adapter-react";
import {
  campaignPda, configPda, confirmTx, deliveryAccounts, deliveryPda, getProgram, independentPda, rulesPda, supplierPda, vknValid, witnessPda,
  type CampaignView, type InvoiceView,
} from "./chain";

type W = Pick<WalletContextState, "sendTransaction"> & { publicKey: PublicKey | null };
export type RegKind = "independent" | "supplier" | "witness";
export const KIND_ID: Record<RegKind, number> = { independent: 0, supplier: 1, witness: 2 };

function program(conn: Connection, who: PublicKey) {
  const ro = { publicKey: who, signTransaction: async <T,>(t: T) => t, signAllTransactions: async <T,>(t: T[]) => t };
  return getProgram(new AnchorProvider(conn, ro as never, { commitment: "confirmed" }));
}
async function send(conn: Connection, w: W, ixs: TransactionInstruction[]) {
  if (!w.publicKey) throw new Error("Connect your wallet first.");
  if ((await conn.getBalance(w.publicKey)) < 3_000_000) throw new Error("Your wallet needs about 0.003 devnet SOL for the fee and the registry entry's rent.");
  const tx = new Transaction().add(...ixs);
  tx.feePayer = w.publicKey;
  const sig = await w.sendTransaction(tx, conn);
  await confirmTx(conn, sig);
  return sig;
}

export async function applyIndependent(conn: Connection, w: W, f: { name: string; title: string; firm: string; licence: string }) {
  const me = w.publicKey!;
  return send(conn, w, [await program(conn, me).methods.applyIndependent(f.name.trim(), f.title.trim(), f.firm.trim(), f.licence.trim())
    .accounts({ wallet: me, independent: independentPda(me), systemProgram: SystemProgram.programId }).instruction()]);
}
export async function applySupplier(conn: Connection, w: W, f: { legalName: string; vkn: string; city: string }) {
  const me = w.publicKey!;
  if (!vknValid(f.vkn)) throw new Error("That tax number (VKN) fails its checksum. Check the 10 digits.");
  return send(conn, w, [await program(conn, me).methods.applySupplier(f.legalName.trim(), [...new TextEncoder().encode(f.vkn)], f.city.trim())
    .accounts({ wallet: me, supplier: supplierPda(me), systemProgram: SystemProgram.programId }).instruction()]);
}
export async function applyWitness(conn: Connection, w: W, f: { title: string; institution: string; city: string }) {
  const me = w.publicKey!;
  return send(conn, w, [await program(conn, me).methods.applyWitness(f.title.trim(), f.institution.trim(), f.city.trim())
    .accounts({ wallet: me, witness: witnessPda(me), systemProgram: SystemProgram.programId }).instruction()]);
}
/** The desk verifies (true) or revokes (false) a registry entry. */
export async function verifyEntry(conn: Connection, w: W, kind: RegKind, entry: string, active: boolean) {
  const me = w.publicKey!;
  return send(conn, w, [await program(conn, me).methods.verifyEntry(KIND_ID[kind], active).accounts({ desk: me, config: configPda(), entry: new PublicKey(entry) }).instruction()]);
}
/** The charity switches a fresh campaign (no gifts, no invoices yet) to the new rules. */
export async function adoptRulesIx(conn: Connection, authority: PublicKey, campaign: PublicKey, independent: PublicKey) {
  return program(conn, authority).methods.adoptRules()
    .accounts({ authority, campaign, independent: independentPda(independent), rules: rulesPda(campaign), systemProgram: SystemProgram.programId }).instruction();
}
export async function adoptRules(conn: Connection, w: W, c: CampaignView, independent: string) {
  return send(conn, w, [await adoptRulesIx(conn, w.publicKey!, new PublicKey(c.pda), new PublicKey(independent))]);
}
export async function acceptSeatIx(conn: Connection, me: PublicKey, campaign: PublicKey) {
  return program(conn, me).methods.acceptSeat().accounts({ independent: me, campaign, rules: rulesPda(campaign) }).instruction();
}
export async function acceptSeat(conn: Connection, w: W, c: CampaignView) {
  return send(conn, w, [await acceptSeatIx(conn, w.publicKey!, new PublicKey(c.pda))]);
}
export const CONDITIONS = ["ok", "partial", "damaged"] as const;
/** A desk-verified witness confirms that goods arrived, with the sha256 of their photo. */
export async function confirmDeliveryIx(conn: Connection, me: PublicKey, inv: InvoiceView, photo: Uint8Array, count: number, condition: (typeof CONDITIONS)[number], independent?: string) {
  const invoice = new PublicKey(inv.pda);
  return program(conn, me).methods.confirmDelivery([...photo], Math.max(1, Math.round(count)), CONDITIONS.indexOf(condition))
    .accounts({ witness: me, witnessReg: witnessPda(me), invoice, delivery: deliveryPda(invoice, me), systemProgram: SystemProgram.programId })
    .remainingAccounts(deliveryAccounts(campaignPda(inv.campaign), independent)).instruction();
}
export async function confirmDelivery(conn: Connection, w: W, inv: InvoiceView, photo: Uint8Array, count: number, condition: (typeof CONDITIONS)[number], independent?: string) {
  return send(conn, w, [await confirmDeliveryIx(conn, w.publicKey!, inv, photo, count, condition, independent)]);
}
export async function sha256(file: Blob) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()));
}
