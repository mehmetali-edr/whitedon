// Yearly zakat statement rows (pure, unit-tested). Rows are matched by exact ids, never by amount or
// time: each zakat-wallet receipt names the donation record of each split (the server read them
// from the verified transaction, lib/hawl), and a zakat gift made on a campaign page is its own
// donation record (kind 1). A general gift (kind 0) is never zakat.
// Receipts written before ids were kept cannot be matched exactly: those rows are shown as
// "needs review" and kept out of the verified total.
// Demo payments never count in a personal statement: demo receipts are labelled "demo", and a zakat
// gift with no receipt counts as a campaign-page gift only when the server checked its transaction
// (DirectClass: it carried no zakat-wallet memo). Unchecked or unclear gifts are "needs review".
import type { DonationView } from "./chain";
import type { ZakatReceipt } from "./hawl";
import type { GuestMatch } from "./zakatLink";

export type RowStatus = "verified" | "review" | "declared" | "demo" | "pending";
/** What the server found in the transaction of a zakat gift that no receipt names:
 *  page = given on a campaign page (no zakat-wallet memo); demo = a demo-period payment whose receipt
 *  was not saved; pending = a zakat-wallet payment of this person whose receipt was not saved;
 *  other = a zakat-wallet payment made for someone else. */
export type DirectClass = "page" | "demo" | "pending" | "other";
export type StatementRow = {
  year: number; at: number; campaign: number; amount: number; via: "wallet" | "page" | "declared" | "guest";
  status: RowStatus; tx?: string; donation?: string; receiptYear?: number; track?: string; note?: string;
  /** refunded to the donor when the campaign closed (kept visible, taken out of the net total) */
  refunded?: number;
  /** what the giver said it was for: counted toward a period, a separate payment, or a separate payment for someone else */
  link?: "period" | "separate" | "separate-other" | "correction";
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
export function statementRows(receipts: ZakatReceipt[], donations: DonationView[], wallet: string, otherReceipts: ZakatReceipt[] = [], includeDirect = true, directClass?: Record<string, DirectClass> | null, mode: "personal" | "demo" = "personal"): StatementRow[] {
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
      // a demo receipt in a personal statement (an older demo period kept on the personal track) is shown, never counted
      const demo = mode === "personal" && !!r.demo;
      rows.push({
        year: yearOf(r.at), at: r.at, campaign: s.campaign, amount: s.amount, via: r.declared ? "declared" : "wallet",
        status: demo ? "demo" : r.review ? "review" : r.declared ? "declared" : s.donation ? "verified" : "review",
        link: r.once ? (r.onBehalf ? "separate-other" : "separate") : r.period ? "period" : undefined,
        tx: r.tx || undefined, donation: s.donation, receiptYear: r.year, track: s.donation ? `/track/${s.donation}` : undefined, refunded: s.donation ? refundOf.get(s.donation) : undefined,
        note: demo ? "demo payment in test money: not counted" : r.review ? r.review : r.declared ? "declared by you, paid outside WhiteDon" : s.donation ? undefined : "older receipt without a donation record id: check it on Solana",
        ...(r.fx ? { fx: r.fx } : {}),
      });
    }
  }
  for (const d of direct) {
    if (d.kindId !== 1 || d.donor !== wallet || claimed.has(d.pda)) continue;
    // a zakat gift that an older receipt (without ids) may already cover: shown, not counted
    const maybe = legacy.some((l) => l.campaign === d.campaign && Math.abs(l.amount - d.amount) < 0.005);
    const cls = directClass?.[d.pda];
    if (cls === "other") continue; // paid for someone else through the zakat wallet: theirs, not Me's
    const [status, note]: [RowStatus, string | undefined] =
      cls === "demo" ? ["demo", "a demo payment (test money) whose receipt was not saved: not counted"]
      : cls === "pending" ? ["pending", "paid through the zakat wallet, but its receipt was not saved: pending reconciliation, not counted"]
      : cls !== "page" ? ["review", directClass ? "not checked yet: kept out of the total" : "could not be checked right now: kept out of the total"]
      : maybe ? ["review", "may be part of an older receipt above"]
      : ["verified", undefined];
    rows.push({ year: yearOf(d.time), at: d.time, campaign: d.campaign, amount: d.amount, via: "page", status, link: "separate", donation: d.pda, track: `/track/${d.pda}`, refunded: d.refund?.amount, note });
  }
  return rows.sort((a, b) => b.at - a.at);
}

/**
 * The practice (demo) statement only: guest AED test payments counted toward the practice period, and
 * their corrections (refunds, chargebacks) as rows of their own, never overwriting the payment's row.
 */
export function guestRows(ms: GuestMatch[], campaignOf: (m: GuestMatch) => number = (m) => m.campaign ?? 0): StatementRow[] {
  const rows: StatementRow[] = [];
  for (const m of ms) {
    rows.push({ year: yearOf(m.at), at: m.at, campaign: campaignOf(m), amount: m.usdCents / 100, via: "guest", status: "verified", link: "period", track: `/pay-card/${m.payment}`, note: `card or Aani test payment of AED ${(m.aedFils / 100).toFixed(2)} at ${m.peg}, counted toward the practice period` });
    for (const c of m.corrections) rows.push({ year: yearOf(c.at), at: c.at, campaign: campaignOf(m), amount: -c.usdCents / 100, via: "guest", status: "verified", link: "correction", track: `/pay-card/${m.payment}`, note: c.kind === "chargeback" ? "correction: chargeback, put back on the practice period" : c.kind === "refund" ? "correction: refunded in full, put back on the practice period" : "correction: partly refunded, put back on the practice period" });
  }
  return rows;
}

/** The zakat gifts of this wallet that no receipt names: the server checks their transactions. */
export function unclaimedZakat(donations: DonationView[], wallet: string, receipts: ZakatReceipt[]) {
  const claimed = new Set(receipts.flatMap((r) => r.splits.map((s) => s.donation).filter(Boolean) as string[]));
  return donations.filter((d) => d.kindId === 1 && d.donor === wallet && !claimed.has(d.pda)).map((d) => d.pda);
}

/** Totals kept apart: only verified rows make the verified total. In cents, then back to dollars. */
export function statementTotals(rows: StatementRow[]) {
  const sum = (st: RowStatus) => rows.filter((r) => r.status === st).reduce((t, r) => t + Math.round(r.amount * 100), 0) / 100;
  const refunded = rows.filter((r) => r.status === "verified").reduce((t, r) => t + Math.round((r.refunded ?? 0) * 100), 0) / 100;
  // demo rows count nowhere; pending rows wait with the ones that need review
  return { verified: sum("verified"), declared: sum("declared"), review: Math.round((sum("review") + sum("pending")) * 100) / 100, demo: sum("demo"), refunded, net: Math.round((sum("verified") - refunded + sum("declared")) * 100) / 100 };
}
