// "Give quietly": a giver asks WhiteDon not to show their wallet or the amount of a gift on the site.
// Stored by donation account (and the transaction that made it), written only with the giver's own
// wallet signature. This hides the gift on WhiteDon only: the Solana record stays public.
import "server-only";
import bs58 from "bs58";
import { ed25519Ok, validAddress } from "./auth";
import { conn, getState, invalidate } from "./server";
import { store, update } from "./store";
import { quietText } from "./quietText";

const KEY = "quiet-gifts";
export type Quiet = Record<string, { sig: string; at: number }>;

export const listQuiet = async () => (await store.get<Quiet>(KEY)) ?? {};

/** Marks the giver's donations made in transaction `sig` as quiet; returns their donation accounts. */
export async function markQuiet(b: { sig: unknown; address: unknown; signature: unknown }) {
  const sig = String(b.sig ?? "");
  if (!/^[1-9A-HJ-NP-Za-km-z]{60,100}$/.test(sig)) throw new Error("Unknown transaction.");
  if (!validAddress(b.address)) throw new Error("Invalid wallet address.");
  const address = b.address as string;
  let signature: Uint8Array;
  try { signature = bs58.decode(String(b.signature ?? "")); } catch { throw new Error("Bad signature."); }
  if (!ed25519Ok(address, quietText(sig), signature)) throw new Error("The wallet's signature does not match.");
  const tx = await conn.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
  if (!tx) throw new Error("The transaction is not on Solana yet. Try again in a moment.");
  const accounts = new Set(tx.transaction.message.getAccountKeys().staticAccountKeys.map((k) => k.toBase58()));
  invalidate();
  const state = await getState(0);
  const mine = state.donations.filter((d) => accounts.has(d.pda) && d.donor === address).map((d) => d.pda);
  if (!mine.length) throw new Error("No gift from this wallet in that transaction.");
  await update<Quiet>(KEY, {}, (q) => { for (const p of mine) q[p] = { sig, at: Date.now() }; });
  return mine;
}
