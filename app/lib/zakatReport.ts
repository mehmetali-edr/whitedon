// The charity's zakat books, from chain state plus its own review records (pure, unit-tested).
// Invoice values (a tagged invoice may be paid partly from other gifts once the zakat runs out):
// allocated (asnaf-tagged invoices) vs paid vs confirmed delivered vs short vs disputed, by campaign
// and by asnaf. Recipient identities never appear: receipts are counted, not listed by wallet.
import { type CampaignView, type ChainState, type InvoiceView } from "./chain";
import { fundTotals } from "./fundAccounting";
import { ASNAF, zakatEligible } from "./zakat";
import { payoutState, PAYOUT_LABEL } from "./invoiceState";

export const METHODS = ["in-kind goods", "cash to the recipient", "voucher", "service"] as const;
export type Method = (typeof METHODS)[number];
/** A charity's own eligibility review of a campaign. It is the charity's statement, not a ruling. */
export type Review = {
  id: string; campaign: number; asnaf: number[]; method: Method; policy: string; reviewer: string; at: number;
  /** a named scholar or board the charity consulted; absent = no expert review recorded */
  expert?: { name: string; role: string; at: number } | null;
  note?: string; by: string;
};
export type Dispute = { id: string; campaign: number; invoice: string; raisedBy: "recipient" | "donor" | "witness" | "staff"; reason: string; at: number; by: string; resolved?: { at: number; note: string } | null };

type Bucket = { allocated: number; paid: number; delivered: number; short: number; disputes: number; units: number; confirmedUnits: number };
const empty = (): Bucket => ({ allocated: 0, paid: 0, delivered: 0, short: 0, disputes: 0, units: 0, confirmedUnits: 0 });
const r2 = (n: number) => Math.round(n * 100) / 100;

const live = (i: InvoiceView) => i.status !== "vetoed" && i.status !== "voided" && !i.withdrawn;
/** Only a one-time code a registered witness issued, redeemed by the recipient, counts as a confirmation:
 *  the program also takes an "I received it" from any wallet, and those are not counted here. */
export const codeConfirmations = (i: InvoiceView) => (i.receipts ?? []).filter((r) => r.byCode && r.confirmed).length;
/** How many units an invoice buys ("100 × Food parcel @ $36"), 1 when the line names none. */
export const unitsOf = (i: InvoiceView) => Math.max(1, Number(i.description.match(/^\s*(\d+)\s*[×x]/i)?.[1] ?? 1));
const confirmedShare = (i: InvoiceView) => Math.min(codeConfirmations(i), unitsOf(i)) / unitsOf(i);
const confirmed = (i: InvoiceView) => codeConfirmations(i) >= unitsOf(i);
const short = (i: InvoiceView) => !!i.deliveries?.some((d) => d.condition !== "ok");

export function campaignReport(c: CampaignView, invoices: InvoiceView[], reviews: Review[], disputes: Dispute[]) {
  const mine = invoices.filter((i) => i.campaign === c.id);
  const open = disputes.filter((d) => d.campaign === c.id && !d.resolved);
  const byAsnaf = new Map<number, Bucket>();
  let pending = 0;
  for (const i of mine.filter((x) => live(x) && x.asnaf)) {
    const b = byAsnaf.get(i.asnaf!) ?? empty();
    b.allocated = r2(b.allocated + i.amount);
    if (i.status === "paid") {
      b.paid = r2(b.paid + i.amount);
      // confirmed value grows with each recipient's code: 1 of 100 parcels confirmed is 1% of the invoice
      b.delivered = r2(b.delivered + i.amount * confirmedShare(i));
      b.units += unitsOf(i);
      b.confirmedUnits += Math.min(codeConfirmations(i), unitsOf(i));
      if (short(i)) b.short = r2(b.short + i.amount);
    } else pending = r2(pending + i.amount);
    b.disputes += open.filter((d) => d.invoice === i.pda).length;
    byAsnaf.set(i.asnaf!, b);
  }
  // the verified zakat figures, from the zakat ledger (lib/fundAccounting); null = the ledger could not be read
  const f = fundTotals(c);
  const review = reviews.filter((r) => r.campaign === c.id).sort((a, b) => b.at - a.at)[0] ?? null;
  return {
    campaign: c.id,
    eligible: zakatEligible(c.category),
    collected: c.zakatRaised,
    distributed: f.zakat.spent,
    pending,
    /** zakat left in a closed campaign: not refunded by formula, waiting for a human decision */
    held: f.zakatHeld,
    refunded: f.zakat.refunded,
    left: f.zakat.left,
    ledger: f.ledger,
    asnaf: [...byAsnaf.entries()].sort((a, b) => a[0] - b[0]).map(([k, v]) => ({ asnaf: k, name: ASNAF[k - 1]?.name ?? "?", ...v })),
    review,
    expertMissing: !review?.expert,
    openDisputes: open.length,
  };
}

export type Work = { campaign: number; invoice?: string; what: string; detail: string };
/** One list of what the charity has to do next on its zakat campaigns. */
export function workList(cs: CampaignView[], invoices: InvoiceView[], reviews: Review[], disputes: Dispute[]): Work[] {
  const out: Work[] = [];
  for (const c of cs.filter((x) => zakatEligible(x.category))) {
    if (!reviews.some((r) => r.campaign === c.id)) out.push({ campaign: c.id, what: "Eligibility review", detail: "No eligibility review recorded for this campaign." });
    else if (!reviews.filter((r) => r.campaign === c.id).some((r) => r.expert)) out.push({ campaign: c.id, what: "Expert review", detail: "The review names no scholar or board; it is shown as missing." });
    const held = fundTotals(c).zakatHeld;
    if (held === null) out.push({ campaign: c.id, what: "Zakat ledger", detail: "The campaign's zakat ledger could not be read: its zakat figures are unknown until it can." });
    else if (held > 0) out.push({ campaign: c.id, what: "Unused zakat", detail: "The campaign is closed with zakat left; it is held until a person decides what happens to it." });
    for (const i of invoices.filter((x) => x.campaign === c.id && live(x))) {
      const p = payoutState(c, i);
      if (i.status === "pending" && c.zakatRaised > 0 && !i.asnaf && !i.approvals.length) out.push({ campaign: c.id, invoice: i.pda, what: "Asnaf tag", detail: "Untagged: it can only use the general gifts. Tag it before any signer approves if it serves zakat recipients." });
      if (p === "audit" || p === "approvals" || p === "ready") out.push({ campaign: c.id, invoice: i.pda, what: "Payout", detail: PAYOUT_LABEL[p] });
      if (i.status === "paid" && !i.deliveries?.length) out.push({ campaign: c.id, invoice: i.pda, what: "Delivery", detail: "Paid; no witness has recorded the delivery yet." });
      else if (i.status === "paid" && short(i)) out.push({ campaign: c.id, invoice: i.pda, what: "Short delivery", detail: "The witness recorded a partial or damaged delivery." });
      if (i.status === "paid" && i.asnaf && !confirmed(i)) out.push({ campaign: c.id, invoice: i.pda, what: "Recipient confirmation", detail: `${Math.min(codeConfirmations(i), unitsOf(i))}/${unitsOf(i)} confirmed with a witness's one-time code.` });
    }
    for (const d of disputes.filter((x) => x.campaign === c.id && !x.resolved)) out.push({ campaign: c.id, invoice: d.invoice, what: "Dispute", detail: `Raised by the ${d.raisedBy}: ${d.reason}` });
  }
  return out;
}

const csvCell = (v: unknown) => {
  const s = String(v ?? "");
  // quote, and keep spreadsheet formulas from running
  return /^[=+\-@]/.test(s) ? `"'${s.replace(/"/g, '""')}"` : /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/** One row per zakat-tagged invoice, with the Solana references; no recipient wallets or names. */
export function zakatCsv(state: Pick<ChainState, "campaigns" | "invoices">, ids: number[], name: (id: number) => string) {
  const head = ["campaign_id", "campaign", "invoice_account", "asnaf", "amount_usd", "invoice_status", "payout_state", "delivery_records", "short_delivery", "units", "confirmed_by_witness_code", "receipt_accounts", "invoice_file_sha256"];
  const rows = state.invoices
    .filter((i) => ids.includes(i.campaign) && i.asnaf)
    .map((i) => {
      const c = state.campaigns.find((x) => x.id === i.campaign)!;
      return [i.campaign, name(i.campaign), i.pda, ASNAF[i.asnaf! - 1]?.name, i.amount.toFixed(2), i.withdrawn ? "withdrawn" : i.status, PAYOUT_LABEL[payoutState(c, i)], i.deliveries?.length ?? 0, short(i) ? "yes" : "no", unitsOf(i), codeConfirmations(i), (i.receipts ?? []).map((r) => r.pda).join(" "), i.hash];
    });
  return [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
}
