// Devnet faucet: 500 tUSD (test dollars) + a little SOL for fees.
import { PublicKey, SystemProgram, Transaction, LAMPORTS_PER_SOL } from "@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createMintToInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { MINT, toUnits } from "@/lib/chain";
import { conn, keys, sendTx } from "@/lib/server";
import { limited } from "@/lib/ratelimit";

const last = new Map<string, number>();

export async function POST(req: Request) {
  const rl = limited(req, "faucet", 5, 600);
  if (rl) return rl;
  let owner: PublicKey;
  try {
    owner = new PublicKey((await req.json()).wallet);
  } catch {
    return Response.json({ error: "Invalid wallet address" }, { status: 400 });
  }
  const k = owner.toBase58();
  if (Date.now() - (last.get(k) ?? 0) < 60_000) return Response.json({ error: "One top-up per minute, please." }, { status: 429 });
  last.set(k, Date.now());

  const org = keys.org;
  const ata = getAssociatedTokenAddressSync(MINT, owner);
  const tx = new Transaction()
    .add(createAssociatedTokenAccountIdempotentInstruction(org.publicKey, ata, owner, MINT))
    .add(createMintToInstruction(MINT, ata, org.publicKey, toUnits(500).toNumber()));
  if ((await conn.getBalance(owner)) < 0.01 * LAMPORTS_PER_SOL)
    tx.add(SystemProgram.transfer({ fromPubkey: org.publicKey, toPubkey: owner, lamports: 0.01 * LAMPORTS_PER_SOL }));
  try {
    const sig = await sendTx(tx, [org]);
    return Response.json({ sig });
  } catch (e) {
    last.delete(k);
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
