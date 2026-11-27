// Campaign organiser submits a supplier invoice; the AI Auditor reviews it right away.
import { createHash } from "node:crypto";
import { PublicKey, Transaction } from "@solana/web3.js";
import { CHAIN, campaignPda, invoicePda, toUnits } from "@/lib/chain";
import { getState, keys, programAs, sendTx } from "@/lib/server";
import { auditInvoice } from "@/lib/auditor";
import { programError } from "@/lib/errors";

export async function POST(req: Request) {
  const b = (await req.json()) as { campaign: number; qty: number; item: string; unit: number; supplier?: number };
  const qty = Math.round(Number(b.qty));
  const unit = Number(b.unit);
  const item = String(b.item || "").trim().slice(0, 60);
  if (!(qty > 0) || !(unit > 0) || !item)
    return Response.json({ error: "Quantity, item and unit price are required" }, { status: 400 });

  const description = `${qty} × ${item} @ $${unit}`;
  const camp = campaignPda(Number(b.campaign));
  const hash = createHash("sha256").update(`${camp.toBase58()}:${description}:${Date.now()}`).digest();
  const pda = invoicePda(camp, hash);
  const payee = new PublicKey(CHAIN.suppliers[(b.supplier ?? 0) % CHAIN.suppliers.length]);
  const org = keys.org;
  try {
    const ix = await programAs(org)
      .methods.submitInvoice([...hash], toUnits(qty * unit), payee, description, `ipfs://whitedon-demo/${hash.toString("hex").slice(0, 16)}`)
      .accounts({ authority: org.publicKey, campaign: camp, invoice: pda })
      .instruction();
    const sig = await sendTx(new Transaction().add(ix), [org]);
    const state = await getState(0);
    const inv = state.invoices.find((i) => i.pda === pda.toBase58());
    const note = inv ? await auditInvoice(inv, state) : null;
    return Response.json({ sig, invoice: pda.toBase58(), note });
  } catch (e) {
    return Response.json({ error: programError(e) }, { status: 400 });
  }
}
