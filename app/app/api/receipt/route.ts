// v8: a recipient without a wallet redeems the one-time code a verified witness gave them. WhiteDon's
// key pays the network fee; the program checks sha256(code) against the receipt and marks it received.
// Nothing about the person is stored: only the hash the witness wrote and the asnaf class.
import { createHash } from "node:crypto";
import { PublicKey, Transaction } from "@solana/web3.js";
import { receiptPda } from "@/lib/chain";
import { limited } from "@/lib/ratelimit";
import { getState, invalidate, keys, programAs, sendTx } from "@/lib/server";
import { programError } from "@/lib/errors";

// a cold read from the public fallback RPC takes about 35 s (lib/rpcFailover.ts)
export const maxDuration = 60;

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const rl = limited(req, "receipt", 10, 60);
  if (rl) return rl;
  let b: { invoice?: unknown; code?: unknown };
  try { b = await req.json(); } catch { return Response.json({ error: "Bad request" }, { status: 400 }); }
  const code = String(b.code ?? "").trim().toUpperCase();
  if (!/^WD-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code)) return Response.json({ error: "The code looks like WD-XXXX-XXXX." }, { status: 400 });
  let invoice: PublicKey;
  try { invoice = new PublicKey(String(b.invoice ?? "")); } catch { return Response.json({ error: "Unknown invoice." }, { status: 400 }); }
  const receipt = receiptPda(invoice, createHash("sha256").update(code).digest());
  const p = programAs(keys.org);
  const r = await p.account.receipt.fetchNullable(receipt).catch(() => null);
  if (!r) return Response.json({ error: "This code does not match a receipt for this delivery." }, { status: 400 });
  if (r.confirmed) return Response.json({ error: "This code was already used." }, { status: 400 });
  try {
    const ix = await p.methods.redeemReceiptCode(Buffer.from(code)).accounts({ payer: keys.org.publicKey, receipt }).instruction();
    const sig = await sendTx(new Transaction().add(ix), [keys.org]);
    invalidate();
    void getState(0).catch(() => {});
    return Response.json({ ok: true, sig, asnaf: r.asnaf });
  } catch (e) {
    return Response.json({ error: programError(e) }, { status: 400 });
  }
}
