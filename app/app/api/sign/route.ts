// Signers sign in their own wallets. This route never signs for anyone: it checks the off-chain
// rules (not withdrawn; a delivery photo first for purchases made against an order), then builds the
// unsigned approve / veto transaction for the signer's address. When an approval completes the rule
// set, the payout (execute) rides in the same transaction, paid for by the signer.
// The program itself checks that the wallet is one of the campaign's signers.
import { PublicKey, Transaction } from "@solana/web3.js";
import { approveAccounts, ended, requiredApprovals, timedOut } from "@/lib/chain";
import { conn, executeIxs, getState, keys, programAs } from "@/lib/server";
import { listWithdrawn } from "@/lib/withdraw";
import { listMetas } from "@/lib/invoiceMeta";
import { listEvidence } from "@/lib/evidence";
import { limited } from "@/lib/ratelimit";
import { validAddress } from "@/lib/auth";
import { SCHEMAS, body } from "@/lib/validate";

// a cold read from the public fallback RPC takes about 35 s (lib/rpcFailover.ts)
export const maxDuration = 60;

export async function POST(req: Request) {
  const rl = limited(req, "sign", 30, 60);
  if (rl) return rl;
  const b = await body(req, SCHEMAS.sign);
  if (b instanceof Response) return b;
  const { invoice, signer, action } = b as { invoice?: string; signer?: unknown; action?: string };
  if (typeof signer !== "string" || !validAddress(signer))
    return Response.json({ error: "Signers sign in their own wallet now. Connect it (or a sandbox signer) and try again." }, { status: 400 });
  if (action !== "approve" && action !== "veto") return Response.json({ error: "Unknown action" }, { status: 400 });
  const state = await getState(0);
  const inv = state.invoices.find((i) => i.pda === invoice);
  const c = inv && state.campaigns.find((x) => x.id === inv.campaign);
  if (!inv || !c) return Response.json({ error: "Invoice not found" }, { status: 404 });
  const idx = c.signers.indexOf(signer);
  if (idx < 0) return Response.json({ error: "This wallet is not one of the campaign's signers." }, { status: 403 });
  if (inv.status !== "pending") return Response.json({ error: "This invoice is already decided." }, { status: 400 });
  if (inv.approvals.includes(idx)) return Response.json({ error: "You already approved this invoice." }, { status: 400 });
  if ((await listWithdrawn())[inv.pda]) return Response.json({ error: "The charity withdrew this invoice, so it can no longer be approved." }, { status: 400 });
  // Bought against a purchase order: the delivery photo must be on record before anyone approves.
  if (action === "approve" && (await listMetas().catch(() => ({} as Record<string, { order?: string }>)))[inv.pda]?.order) {
    const photo = (await listEvidence()).some((e) => e.invoice === inv.pda && e.kind === "delivery" && !e.withdrawn);
    if (!photo) return Response.json({ error: "Add the delivery photo first. Purchases made against an order are approved only after the delivery is on record." }, { status: 400 });
  }

  const who = new PublicKey(signer);
  const accounts = { signer: who, campaign: new PublicKey(c.pda), invoice: new PublicKey(inv.pda) };
  const p = programAs(keys.org); // only used to encode instructions; nothing is signed here
  const tx = new Transaction().add(action === "veto" ? await p.methods.veto().accounts(accounts).instruction() : await (() => { const a = approveAccounts(accounts.campaign, accounts.invoice, who); return p.methods.approveSigned().accounts(a.accounts).remainingAccounts(a.rest).instruction(); })());
  // Audited, or past the auditor timeout (then every signer is needed); never once the campaign ended.
  const paid = action === "approve" && !ended(c) && (inv.audited || timedOut(c, inv)) && inv.approvals.length + 1 >= requiredApprovals(c, inv)
    // new rules: the payout also needs the independent signer (this approval or an earlier one) and a verified supplier
    && (!c.rules || (c.rules.accepted && (signer === c.rules.independent || inv.approvals.includes(c.signers.indexOf(c.rules.independent)))
      && !!state.registry?.suppliers.some((x) => x.wallet === inv.payee && x.active)));
  if (paid) tx.add(...(await executeIxs(c, inv, who)));
  tx.feePayer = who;
  tx.recentBlockhash = (await conn.getLatestBlockhash("confirmed")).blockhash;
  return Response.json({ transaction: tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64"), paid, signerIndex: idx });
}
