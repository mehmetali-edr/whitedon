// Demo signing: the three campaign signers' devnet keys are held by the server
// so a judge can play each role. Approve or veto; pays out automatically when
// the approval completes the rule set.
import { PublicKey, Transaction } from "@solana/web3.js";
import { requiredApprovals } from "@/lib/chain";
import { executeIxs, getState, keys, programAs, sendTx } from "@/lib/server";
import { programError } from "@/lib/errors";
import { listWithdrawn } from "@/lib/withdraw";
import { listMetas } from "@/lib/invoiceMeta";
import { listEvidence } from "@/lib/evidence";

export async function POST(req: Request) {
  const { invoice, signer, action } = (await req.json()) as { invoice: string; signer: number; action: "approve" | "veto" };
  const state = await getState(0);
  const inv = state.invoices.find((i) => i.pda === invoice);
  const c = inv && state.campaigns.find((x) => x.id === inv.campaign);
  if (!inv || !c) return Response.json({ error: "Invoice not found" }, { status: 404 });
  if ((await listWithdrawn())[inv.pda]) return Response.json({ error: "The charity withdrew this invoice, so it can no longer be approved." }, { status: 400 });
  if (![0, 1, 2].includes(signer)) return Response.json({ error: "Unknown signer" }, { status: 400 });
  // Bought against a purchase order: the delivery photo must be on record before anyone approves.
  if (action === "approve" && (await listMetas().catch(() => ({} as Record<string, { order?: string }>)))[inv.pda]?.order) {
    const photo = (await listEvidence()).some((e) => e.invoice === inv.pda && e.kind === "delivery" && !e.withdrawn);
    if (!photo) return Response.json({ error: "Add the delivery photo first. Purchases made against an order are approved only after the delivery is on record." }, { status: 400 });
  }

  const kp = keys.signer(signer);
  const org = keys.org;
  const accounts = { signer: kp.publicKey, campaign: new PublicKey(c.pda), invoice: new PublicKey(inv.pda) };
  const p = programAs(kp);
  const tx = new Transaction().add(
    action === "veto"
      ? await p.methods.veto().accounts(accounts).instruction()
      : await p.methods.approve().accounts(accounts).instruction()
  );
  let paid = false;
  if (
    action === "approve" &&
    inv.audited &&
    !inv.approvals.includes(signer) &&
    inv.approvals.length + 1 >= requiredApprovals(c, inv)
  ) {
    tx.add(...(await executeIxs(c, inv)));
    paid = true;
  }
  try {
    const sig = await sendTx(tx, [org, kp]);
    return Response.json({ sig, paid });
  } catch (e) {
    return Response.json({ error: programError(e) }, { status: 400 });
  }
}
