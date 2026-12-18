// The charity can withdraw an invoice it submitted by mistake (wrong file, cancelled order), but
// only while no signer has approved it: after that it is part of a decision and stays. Nothing is
// deleted: the invoice stays visible as "withdrawn" with the reason, and the charity signs the
// withdrawal on Solana (memo = sha256 of the withdrawal record). Signers can no longer approve it.
import "server-only";
import { createHash } from "node:crypto";
import type { InvoiceView } from "./chain";
import { memoText } from "./memo";
import { anchorAs } from "./memoServer";
import { getState, keys } from "./server";
import { store, update } from "./store";

export type Withdrawal = { at: number; reason: string; tx: string };
const KEY = "withdrawn";

export const listWithdrawn = async () => (await store.get<Record<string, Withdrawal>>(KEY)) ?? {};
export const withdrawRecord = (inv: InvoiceView, reason: string) =>
  `whitedon-invoice-withdrawn|${inv.pda}|${inv.hash}|campaign:${inv.campaign}|reason:${reason}`;

export async function withdrawInvoice(pda: string, reasonIn: string) {
  const reason = String(reasonIn ?? "").trim().slice(0, 200);
  if (reason.length < 4) throw new Error("Say briefly why the invoice is withdrawn.");
  const inv = (await getState(0)).invoices.find((i) => i.pda === pda);
  if (!inv) throw new Error("Invoice not found.");
  if ((await listWithdrawn())[pda]) throw new Error("This invoice was already withdrawn.");
  if (inv.status !== "pending" || inv.approvals.length > 0)
    throw new Error("A signer has already acted on this invoice, so it stays on the record.");
  const sha = createHash("sha256").update(withdrawRecord(inv, reason)).digest("hex");
  const tx = await anchorAs(keys.org, memoText("withdraw", sha, pda));
  const w: Withdrawal = { at: Math.floor(Date.now() / 1000), reason, tx };
  await update<Record<string, Withdrawal>>(KEY, {}, (m) => void (m[pda] = w));
  await update<{ invoice: string; withdrawn?: Withdrawal }[]>("evidence", [], (l) => {
    for (const e of l) if (e.invoice === pda && !e.withdrawn) e.withdrawn = w;
  });
  // A purchase order whose invoice was withdrawn is open again for a corrected invoice.
  await update<Record<string, { invoice?: string; invoicedAt?: number; status: string; confirm?: unknown; withdrawnInvoices?: string[] }>>("orders", {}, (all) => {
    for (const o of Object.values(all))
      if (o.invoice === pda) {
        o.withdrawnInvoices = [...(o.withdrawnInvoices ?? []), pda];
        o.invoice = undefined;
        o.invoicedAt = undefined;
        o.status = o.confirm ? "confirmed" : "open";
      }
  });
  return w;
}
