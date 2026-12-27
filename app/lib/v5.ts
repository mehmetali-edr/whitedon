"use client";
// v5 actions signed in the user's own wallet: refunds, closing a campaign, settings, signer rotation
// proposals and the disaster fast path. Each builds the instruction from the program's IDL and asks
// the connected wallet to sign; nothing here goes through the server.
import { AnchorProvider } from "@anchor-lang/core";
import { Connection, PublicKey, SystemProgram, Transaction, type TransactionInstruction } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import type { WalletContextState } from "@solana/wallet-adapter-react";
import {
  confirmTx, extPda, ruleAccounts, zakatAccounts, receiptPda, witnessPda, zakatLedgerPda, asnafTagPda, signerLogPda, fastPda, getProgram, invoicePda, proposalPda, refundPda, toUnits, vaultPda,
  type CampaignView, type DonationView, type InvoiceView,
} from "./chain";

type W = Pick<WalletContextState, "sendTransaction"> & { publicKey: PublicKey | null };
const ro = (pubkey: PublicKey) => ({ pubkey, isSigner: false, isWritable: false });

function program(conn: Connection, who: PublicKey) {
  const ro = { publicKey: who, signTransaction: async <T,>(t: T) => t, signAllTransactions: async <T,>(t: T[]) => t };
  return getProgram(new AnchorProvider(conn, ro as never, { commitment: "confirmed" }));
}

async function send(conn: Connection, w: W, ixs: TransactionInstruction[]) {
  if (!w.publicKey) throw new Error("Connect your wallet first.");
  const tx = new Transaction().add(...ixs);
  tx.feePayer = w.publicKey;
  const sig = await w.sendTransaction(tx, conn);
  await confirmTx(conn, sig);
  return sig;
}

/** The settings account is created on first use (anyone may pay for it). */
async function extIxs(conn: Connection, w: W, c: CampaignView) {
  if (c.ext) return [];
  const camp = new PublicKey(c.pda);
  if (await conn.getAccountInfo(extPda(camp))) return [];
  return [await program(conn, w.publicKey!).methods.initExt().accounts({ payer: w.publicKey!, campaign: camp, ext: extPda(camp), systemProgram: SystemProgram.programId }).instruction()];
}

export async function claimRefund(conn: Connection, w: W, c: CampaignView, d: DonationView) {
  const me = w.publicKey!;
  const camp = new PublicKey(c.pda), mint = new PublicKey(c.mint), donation = new PublicKey(d.pda);
  const ata = getAssociatedTokenAddressSync(mint, me);
  return send(conn, w, [
    createAssociatedTokenAccountIdempotentInstruction(me, ata, me, mint),
    await program(conn, me).methods.claimRefund().accounts({
      donor: me, campaign: camp, ext: extPda(camp), donation, refund: refundPda(donation), mint, vault: vaultPda(camp),
      donorToken: ata, tokenProgram: TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId,
    }).remainingAccounts([ro(zakatLedgerPda(camp))]).instruction(),
  ]);
}

export async function configure(conn: Connection, w: W, c: CampaignView, s: { deadline: number; auditTimeout: number; fastCap: number; fastDailyCap: number }) {
  const me = w.publicKey!;
  const camp = new PublicKey(c.pda);
  const { BN } = await import("@anchor-lang/core");
  return send(conn, w, [
    ...(await extIxs(conn, w, c)),
    await program(conn, me).methods.configure(new BN(s.deadline), new BN(s.auditTimeout), toUnits(s.fastCap), toUnits(s.fastDailyCap)).accounts({
      authority: me, campaign: camp, mint: new PublicKey(c.mint), ext: extPda(camp), systemProgram: SystemProgram.programId,
    }).instruction(),
  ]);
}

export async function closeCampaign(conn: Connection, w: W, c: CampaignView) {
  const me = w.publicKey!;
  const camp = new PublicKey(c.pda);
  return send(conn, w, [
    ...(await extIxs(conn, w, c)),
    await program(conn, me).methods.closeCampaign().accounts({ authority: me, campaign: camp, vault: vaultPda(camp), ext: extPda(camp), systemProgram: SystemProgram.programId }).remainingAccounts([ro(zakatLedgerPda(camp))]).instruction(),
  ]);
}

/** kind "rotate": replace `old` with `next`; kind "close": close the campaign (refunds open). */
export async function propose(conn: Connection, w: W, c: CampaignView, kind: "rotate" | "close", old?: string, next?: string) {
  const me = w.publicKey!;
  const camp = new PublicKey(c.pda);
  const nonce = c.ext?.proposalCount ?? 0;
  const zero = PublicKey.default;
  return send(conn, w, [
    ...(await extIxs(conn, w, c)),
    await program(conn, me).methods.propose(kind === "close" ? 1 : 0, old ? new PublicKey(old) : zero, next ? new PublicKey(next) : zero).accounts({
      signer: me, campaign: camp, vault: vaultPda(camp), ext: extPda(camp), proposal: proposalPda(camp, nonce), systemProgram: SystemProgram.programId,
    }).remainingAccounts([...ruleAccounts(camp), ro(zakatLedgerPda(camp)), { pubkey: signerLogPda(camp), isSigner: false, isWritable: true }]).instruction(),
  ]);
}

export async function approveProposal(conn: Connection, w: W, c: CampaignView, proposal: string) {
  const me = w.publicKey!;
  const camp = new PublicKey(c.pda);
  return send(conn, w, [
    await program(conn, me).methods.approveProposal().accounts({
      signer: me, campaign: camp, vault: vaultPda(camp), ext: extPda(camp), proposal: new PublicKey(proposal), systemProgram: SystemProgram.programId,
    }).remainingAccounts([...ruleAccounts(camp), ro(zakatLedgerPda(camp)), { pubkey: signerLogPda(camp), isSigner: false, isWritable: true }]).instruction(),
  ]);
}

/** One signer pays a small invoice now; the AI Auditor reviews it afterwards. */
export async function fastPay(conn: Connection, w: W, c: CampaignView, inv: InvoiceView) {
  const me = w.publicKey!;
  const camp = new PublicKey(c.pda), mint = new PublicKey(c.mint), payee = new PublicKey(inv.payee);
  const invoice = new PublicKey(inv.pda);
  const payeeAta = getAssociatedTokenAddressSync(mint, payee);
  const sig = await send(conn, w, [
    createAssociatedTokenAccountIdempotentInstruction(me, payeeAta, payee, mint),
    await program(conn, me).methods.fastPay().accounts({
      signer: me, campaign: camp, ext: extPda(camp), invoice, fast: fastPda(invoice), mint, vault: vaultPda(camp),
      payeeToken: payeeAta, tokenProgram: TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId,
    }).remainingAccounts([...ruleAccounts(camp, payee, c.rules?.independent), ...zakatAccounts(camp, invoice)]).instruction(),
  ]);
  fetch("/api/auditor", { method: "POST" }).catch(() => {});
  return sig;
}

export async function voidInvoice(conn: Connection, w: W, c: CampaignView, inv: InvoiceView) {
  const camp = new PublicKey(c.pda);
  return send(conn, w, [
    await program(conn, w.publicKey!).methods.voidInvoice().accounts({ campaign: camp, ext: extPda(camp), invoice: new PublicKey(inv.pda) }).instruction(),
  ]);
}

export { invoicePda };

// ---------------------------------------------------------------- v8: the recipient's "I received it"

const sha256 = async (b: Uint8Array) => new Uint8Array(await crypto.subtle.digest("SHA-256", b as BufferSource));

/** The recipient confirms with their own wallet: only sha256(wallet) and the asnaf class go on chain. */
export async function confirmReceipt(conn: Connection, w: W, c: CampaignView, inv: InvoiceView, asnaf: number) {
  const me = w.publicKey!;
  const proof = await sha256(me.toBytes());
  const invoice = new PublicKey(inv.pda);
  return send(conn, w, [
    await program(conn, me).methods.confirmReceipt([...proof], asnaf)
      .accounts({ recipient: me, campaign: new PublicKey(c.pda), invoice, receipt: receiptPda(invoice, proof), systemProgram: SystemProgram.programId })
      .remainingAccounts([ro(asnafTagPda(invoice))]).instruction(),
  ]);
}

/** A one-time code a witness hands to a recipient without a wallet: easy to read out, hard to guess. */
export function newReceiptCode() {
  const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const r = crypto.getRandomValues(new Uint8Array(8));
  const s = Array.from(r, (x) => A[x % A.length]).join("");
  return `WD-${s.slice(0, 4)}-${s.slice(4)}`;
}

/** A desk-verified witness stores only sha256(code) and the asnaf class; the code is shown once. */
export async function issueReceiptCode(conn: Connection, w: W, c: CampaignView, inv: InvoiceView, asnaf: number, code: string) {
  const me = w.publicKey!;
  const proof = await sha256(new TextEncoder().encode(code));
  const invoice = new PublicKey(inv.pda), camp = new PublicKey(c.pda);
  return send(conn, w, [
    await program(conn, me).methods.issueReceiptCode([...proof], asnaf)
      .accounts({ witness: me, witnessReg: witnessPda(me), campaign: camp, invoice, receipt: receiptPda(invoice, proof), systemProgram: SystemProgram.programId })
      .remainingAccounts([...ruleAccounts(camp, undefined, c.rules?.independent), ro(asnafTagPda(invoice))]).instruction(),
  ]);
}
