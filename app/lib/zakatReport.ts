// The charity's zakat books, from chain state plus its own review records (pure, unit-tested).
// Invoice values (a tagged invoice may be paid partly from other gifts once the zakat runs out):
// allocated (asnaf-tagged invoices) vs paid vs confirmed delivered vs short vs disputed, by campaign
// and by asnaf. Recipient identities never appear: receipts are counted, not listed by wallet.
import { fundOf, type CampaignView, type ChainState, type InvoiceView } from "./chain";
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

type Bucket = { allocated: number; paid: number; delivered: number; short: number; disputes: number };
const empty = (): Bucket => ({ allocated: 0, paid: 0, delivered: 0, short: 0, disputes: 0 });
const r2 = (n: number) => Math.round(n * 100) / 100;

const live = (i: InvoiceView) => i.status !== "vetoed" && i.status !== "voided" && !i.withdrawn;
const confirmed = (i: InvoiceView) => !!i.receipts?.some((r) => r.confirmed);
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
      if (confirmed(i)) b.delivered = r2(b.delivered + i.amount);
      if (short(i)) b.short = r2(b.short + i.amount);
    } else pending = r2(pending + i.amount);
    b.disputes += open.filter((d) => d.invoice === i.pda).length;
    byAsnaf.set(i.asnaf!, b);
  }
  const f = fundOf(c);
  const review = reviews.filter((r) => r.campaign === c.id).sort((a, b) => b.at - a.at)[0] ?? null;
  return {
    campaign: c.id,
    eligible: zakatEligible(c.category),
    collected: c.zakatRaised,
    distributed: c.zakatSpent ?? 0,
    pending,
    /** zakat left in a closed campaign: not refunded by formula, waiting for a human decision */
    held: f.zakatHeld,
    refunded: 0,
    left: f.zakat,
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
    if (fundOf(c).zakatHeld > 0) out.push({ campaign: c.id, what: "Unused zakat", detail: "The campaign is closed with zakat left; it is held until a person decides what happens to it." });
    for (const i of invoices.filter((x) => x.campaign === c.id && live(x))) {
      const p = payoutState(c, i);
      if (i.status === "pending" && c.zakatRaised > 0 && !i.asnaf) out.push({ campaign: c.id, invoice: i.pda, what: "Asnaf tag", detail: "Untagged: it can only use the general gifts." });
      if (p === "audit" || p === "approvals" || p === "ready") out.push({ campaign: c.id, invoice: i.pda, what: "Payout", detail: PAYOUT_LABEL[p] });
      if (i.status === "paid" && !i.deliveries?.length) out.push({ campaign: c.id, invoice: i.pda, what: "Delivery", detail: "Paid; no witness has recorded the delivery yet." });
      else if (i.status === "paid" && short(i)) out.push({ campaign: c.id, invoice: i.pda, what: "Short delivery", detail: "The witness recorded a partial or damaged delivery." });
      if (i.status === "paid" && i.asnaf && !confirmed(i)) out.push({ campaign: c.id, invoice: i.pda, what: "Recipient confirmation", detail: "No recipient confirmation yet." });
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
  const head = ["campaign_id", "campaign", "invoice_account", "asnaf", "amount_usd", "invoice_status", "payout_state", "delivery_records", "short_delivery", "recipient_confirmations", "receipt_accounts", "invoice_file_sha256"];
  const rows = state.invoices
    .filter((i) => ids.includes(i.campaign) && i.asnaf)
    .map((i) => {
      const c = state.campaigns.find((x) => x.id === i.campaign)!;
      return [i.campaign, name(i.campaign), i.pda, ASNAF[i.asnaf! - 1]?.name, i.amount.toFixed(2), i.withdrawn ? "withdrawn" : i.status, PAYOUT_LABEL[payoutState(c, i)], i.deliveries?.length ?? 0, short(i) ? "yes" : "no", i.receipts?.filter((r) => r.confirmed).length ?? 0, (i.receipts ?? []).map((r) => r.pda).join(" "), i.hash];
    });
  return [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
}
