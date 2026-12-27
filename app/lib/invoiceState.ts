// Where an invoice stands, as separate states (pure, unit-tested): its payout, and what is known
// about the delivery. "Paid" is not "delivered", a witness's delivery record is not the
// recipient's own confirmation, and the asnaf tag is the charity's own eligibility assessment.
import { ended, independentApproved, requiredApprovals, timedOut, type CampaignView, type InvoiceView } from "./chain";
import { ASNAF } from "./zakat";

export type Payout = "paid" | "vetoed" | "void" | "ended" | "audit" | "approvals" | "ready";
/** ready = every approval it needs is in, only the payout transaction is left (anyone may send it). */
export function payoutState(c: CampaignView, inv: InvoiceView): Payout {
  if (inv.status === "paid") return "paid";
  if (inv.status === "vetoed") return "vetoed";
  if (inv.status !== "pending") return "void";
  if (ended(c)) return "ended";
  if (!inv.audited && !timedOut(c, inv)) return "audit";
  if (inv.approvals.length < requiredApprovals(c, inv) || !independentApproved(c, inv)) return "approvals";
  return "ready";
}
export const PAYOUT_LABEL: Record<Payout, string> = {
  paid: "Paid to the supplier",
  vetoed: "Vetoed: not paid",
  void: "Void: not paid",
  ended: "Campaign ended: cannot be paid",
  audit: "Waiting for the AI Auditor",
  approvals: "Waiting for signer approvals",
  ready: "Approved: waiting for the payout transaction",
};

export type Step = { key: "paid" | "claim" | "partial" | "recipient" | "assessment"; label: string; state: "done" | "warn" | "open" | "none"; detail: string };
/** The delivery side, step by step; nothing is merged into one "done". */
export function deliverySteps(inv: InvoiceView, lastMile?: { expected: number; got: number; bad: number }): Step[] {
  const dels = inv.deliveries ?? [];
  const got = dels.reduce((t, d) => t + d.count, 0);
  const partial = dels.some((d) => d.condition !== "ok") || (!!lastMile && lastMile.got < lastMile.expected) || (lastMile?.bad ?? 0) > 0;
  const confirmed = (inv.receipts ?? []).filter((r) => r.confirmed);
  const waiting = (inv.receipts ?? []).filter((r) => !r.confirmed).length;
  const tag = inv.asnaf ? ASNAF[inv.asnaf - 1] : undefined;
  return [
    { key: "paid", label: "Payment", state: inv.status === "paid" ? "done" : "open", detail: inv.status === "paid" ? "The vault paid the supplier." : "Not paid yet." },
    { key: "claim", label: "Delivery claim", state: dels.length ? "done" : "open", detail: dels.length ? `A verified witness recorded ${got} item${got === 1 ? "" : "s"} handed over.` : "No witness has recorded the delivery yet." },
    { key: "partial", label: "Partial or damaged", state: partial ? "warn" : dels.length ? "none" : "open", detail: partial ? "Part of it is missing or damaged, as reported." : dels.length ? "Nothing missing or damaged reported." : "Unknown until the delivery is recorded." },
    { key: "recipient", label: "Recipient confirmation", state: confirmed.length ? "done" : waiting ? "open" : "none", detail: confirmed.length ? `${confirmed.length} recipient${confirmed.length === 1 ? "" : "s"} confirmed${confirmed.some((r) => !r.byCode) ? " (some with their own wallet, which is public on Solana)" : ""}.` : waiting ? `${waiting} one-time code${waiting === 1 ? "" : "s"} handed out, not used yet.` : "No recipient has confirmed." },
    { key: "assessment", label: "Eligibility (asnaf)", state: tag ? "done" : "none", detail: tag ? `The charity assessed it as ${tag.name} (${tag.en}). This is the charity's own assessment, not a ruling and not checked by WhiteDon.` : "Not tagged: zakat cannot pay it." },
  ];
}
