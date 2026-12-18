// Server side of memo proofs: anchor with a demo key, read a memo back, and check a memo the
// visitor's own wallet signed (the browser sends the signature; we read the transaction from Solana).
import "server-only";
import { Keypair, Transaction } from "@solana/web3.js";
import { MEMO_PROGRAM, memoIx } from "./memo";
import { conn, keys, sendTx } from "./server";

/** Sends a memo transaction signed by a demo key. The org key pays the fee (role keys hold no SOL). */
export async function anchorAs(kp: Keypair, text: string) {
  const payer = keys.org;
  return sendTx(new Transaction().add(memoIx(kp.publicKey, text)), payer.publicKey.equals(kp.publicKey) ? [kp] : [payer, kp]);
}

export type MemoRead = { memos: string[]; signers: string[]; at: number; ok: boolean };

export async function readMemo(sig: string, tries = 1): Promise<MemoRead | null> {
  for (let i = 0; i < tries; i++) {
    const tx = await conn.getParsedTransaction(sig, { maxSupportedTransactionVersion: 0, commitment: "confirmed" }).catch(() => null);
    if (tx) {
      const memos: string[] = [];
      for (const ix of tx.transaction.message.instructions) {
        if (!ix.programId.equals(MEMO_PROGRAM)) continue;
        if ("parsed" in ix && typeof ix.parsed === "string") memos.push(ix.parsed);
      }
      const signers = tx.transaction.message.accountKeys.filter((k) => k.signer).map((k) => k.pubkey.toBase58());
      return { memos, signers, at: tx.blockTime ?? Math.floor(Date.now() / 1000), ok: !tx.meta?.err };
    }
    if (i < tries - 1) await new Promise((r) => setTimeout(r, 1500));
  }
  return null;
}

/** Checks that `sig` is a successful tx signed by `signer` whose memo is exactly `text`. */
export async function checkWalletMemo(sig: unknown, signer: string, text: string) {
  if (typeof sig !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(sig)) throw new Error("No transaction signature.");
  const m = await readMemo(sig, 8);
  if (!m) throw new Error("The transaction is not on devnet yet. Wait a few seconds and try again.");
  if (!m.ok) throw new Error("That transaction failed on chain.");
  if (!m.signers.includes(signer)) throw new Error("The transaction was not signed by the expected wallet.");
  if (!m.memos.includes(text)) throw new Error("The signed memo does not match the record.");
  return m;
}
