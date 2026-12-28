// Completes the payout of an invoice whose approvals are all in. Anyone may send the program's
// execute instruction; WhiteDon's key only pays the network fee. The program re-checks every rule
// (audit or timeout, approvals by the current signers, independent signer, supplier, zakat tag,
// close and deadline), so this cannot pay anything the signers did not approve.
import { PublicKey, Transaction } from "@solana/web3.js";
import { limited } from "@/lib/ratelimit";
import { executeIxs, getState, invalidate, keys, sendTx } from "@/lib/server";
import { payoutState } from "@/lib/invoiceState";
import { listWithdrawn } from "@/lib/withdraw";
import { programError } from "@/lib/errors";

// a cold read from the public fallback RPC takes about 35 s (lib/rpcFailover.ts)
export const maxDuration = 60;

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const rl = limited(req, "payout", 10, 60);
  if (rl) return rl;
  const b = await req.json().catch(() => ({}));
  let pda: string;
  try { pda = new PublicKey(String(b.invoice ?? "")).toBase58(); } catch { return Response.json({ error: "Unknown invoice." }, { status: 400 }); }
  const state = await getState(0);
  const inv = state.invoices.find((i) => i.pda === pda);
  const c = inv && state.campaigns.find((x) => x.id === inv.campaign);
  if (!inv || !c) return Response.json({ error: "Unknown invoice." }, { status: 404 });
  if ((await listWithdrawn())[pda]) return Response.json({ error: "The charity withdrew this invoice." }, { status: 400 });
  const st = payoutState(c, inv);
  if (st === "paid") return Response.json({ ok: true, already: true });
  if (st !== "ready") return Response.json({ error: "This invoice is not ready for payout: " + st }, { status: 400 });
  try {
    const sig = await sendTx(new Transaction().add(...(await executeIxs(c, inv))), [keys.org]);
    invalidate();
    return Response.json({ ok: true, sig });
  } catch (e) {
    return Response.json({ error: programError(e) }, { status: 400 });
  }
}
