// Yearly zakat statement rows (pure, unit-tested). Rows are matched by exact ids, never by amount or
// time: each zakat-wallet receipt names the donation record of each split (the server read them
// from the verified transaction, lib/hawl), and a zakat gift made on a campaign page is its own
// donation record (kind 1). A general gift (kind 0) is never zakat.
// Receipts written before ids were kept cannot be matched exactly: those rows are shown as
// "needs review" and kept out of the verified total.
import type { DonationView } from "./chain";
import type { ZakatReceipt } from "./hawl";

export type RowStatus = "verified" | "review" | "declared";
export type StatementRow = {
  year: number; at: number; campaign: number; amount: number; via: "wallet" | "page" | "declared";
  status: RowStatus; tx?: string; donation?: string; receiptYear?: number; track?: string; note?: string;
  /** refunded to the donor when the campaign closed (kept visible, taken out of the net total) */
  refunded?: number;
  /** the rates stored with the receipt, if any (never today's rate) */
  fx?: { rates: Partial<Record<string, number>>; date: string; source: string };
};
export const yearOf = (at: number) => new Date(at * 1000).getUTCFullYear();

/** one receipt per transaction, whatever was saved twice */
export function uniqueReceipts(rs: ZakatReceipt[]) {
  const seen = new Set<string>();
  return rs.filter((r) => (seen.has(r.tx) ? false : (seen.add(r.tx), true)));
}

/**
 * receipts: this person's receipts; donations: this wallet's donation records (all kinds; for
 * refunds, and for Me also zakat gifts made on campaign pages); otherReceipts: receipts of other
 * people paid from the same wallet (their gifts are theirs, not Me's).
 */
export function statementRows(receipts: ZakatReceipt[], donations: DonationView[], wallet: string, otherReceipts: ZakatReceipt[] = [], includeDirect = true): StatementRow[] {
  const refundOf = new Map(donations.filter((d) => d.refund).map((d) => [d.pda, d.refund!.amount]));
  const direct = includeDirect ? donations : [];
  const rows: StatementRow[] = [];
  const claimed = new Set<string>();
  const legacy: { campaign: number; amount: number }[] = [];
  for (const r of [...receipts, ...otherReceipts]) for (const s of r.splits) {
    if (s.donation) claimed.add(s.donation);
    else legacy.push({ campaign: s.campaign, amount: s.amount });
  }
  for (const r of uniqueReceipts(receipts)) {
    for (const s of r.splits.filter((x) => x.kind === "zakat")) {
      rows.push({
        year: yearOf(r.at), at: r.at, campaign: s.campaign, amount: s.amount, via: r.declared ? "declared" : "wallet",
        status: r.declared ? "declared" : s.donation ? "verified" : "review",
        tx: r.tx || undefined, donation: s.donation, receiptYear: r.year, track: s.donation ? `/track/${s.donation}` : undefined, refunded: s.donation ? refundOf.get(s.donation) : undefined,
        note: r.declared ? "declared by you, paid outside WhiteDon" : s.donation ? undefined : "older receipt without a donation record id: check it on Solana",
        ...(r.fx ? { fx: r.fx } : {}),
      });
    }
  }
  for (const d of direct) {
    if (d.kindId !== 1 || d.donor !== wallet || claimed.has(d.pda)) continue;
    // a zakat gift that an older receipt (without ids) may already cover: shown, not counted
    const maybe = legacy.some((l) => l.campaign === d.campaign && Math.abs(l.amount - d.amount) < 0.005);
    rows.push({ year: yearOf(d.time), at: d.time, campaign: d.campaign, amount: d.amount, via: "page", status: maybe ? "review" : "verified", donation: d.pda, track: `/track/${d.pda}`, refunded: d.refund?.amount, note: maybe ? "may be part of an older receipt above" : undefined });
  }
  return rows.sort((a, b) => b.at - a.at);
}

/** Totals kept apart: only verified rows make the verified total. In cents, then back to dollars. */
export function statementTotals(rows: StatementRow[]) {
  const sum = (st: RowStatus) => rows.filter((r) => r.status === st).reduce((t, r) => t + Math.round(r.amount * 100), 0) / 100;
  const refunded = rows.filter((r) => r.status === "verified").reduce((t, r) => t + Math.round((r.refunded ?? 0) * 100), 0) / 100;
  return { verified: sum("verified"), declared: sum("declared"), review: sum("review"), refunded, net: Math.round((sum("verified") - refunded + sum("declared")) * 100) / 100 };
}
