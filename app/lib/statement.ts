// Yearly zakat statement rows (pure, unit-tested). Two sources: receipts of the zakat wallet (one per
// payment, with its splits) and zakat gifts made straight on campaign pages. A gift that belongs to a
// receipt (of this person or of someone else paid for from the same wallet) is never listed twice.
import type { DonationView } from "./chain";
import type { ZakatReceipt } from "./hawl";

export type StatementRow = { year: number; at: number; campaign: number; amount: number; via: "wallet" | "page"; tx?: string; receiptYear?: number; track?: string };

/** A payment's donation lands in the same transaction: same campaign, same amount, within 5 minutes. */
const WINDOW = 300;
const near = (d: DonationView, campaign: number, amount: number, at: number) => d.campaign === campaign && Math.abs(d.amount - amount) < 0.005 && Math.abs(d.time - at) <= WINDOW;
export const yearOf = (at: number) => new Date(at * 1000).getUTCFullYear();

export function statementRows(receipts: ZakatReceipt[], direct: DonationView[], all: DonationView[], wallet: string, otherReceipts: ZakatReceipt[] = []): StatementRow[] {
  const used = new Set<string>();
  const rows: StatementRow[] = [];
  const mine = all.filter((d) => d.donor === wallet);
  const claim = (campaign: number, amount: number, at: number) => {
    const d = mine.find((x) => !used.has(x.pda) && near(x, campaign, amount, at));
    if (d) used.add(d.pda);
    return d;
  };
  for (const r of receipts)
    for (const s of r.splits.filter((x) => x.kind === "zakat")) {
      const d = claim(s.campaign, s.amount, r.at);
      rows.push({ year: yearOf(r.at), at: r.at, campaign: s.campaign, amount: s.amount, via: "wallet", tx: r.tx, receiptYear: r.year, track: d ? `/track/${d.pda}` : undefined });
    }
  // gifts paid for someone else are theirs, not Me's
  for (const r of otherReceipts) for (const s of r.splits) claim(s.campaign, s.amount, r.at);
  for (const d of direct)
    if (!used.has(d.pda) && d.kindId === 1 && d.donor === wallet) {
      used.add(d.pda);
      rows.push({ year: yearOf(d.time), at: d.time, campaign: d.campaign, amount: d.amount, via: "page", track: `/track/${d.pda}` });
    }
  return rows.sort((a, b) => b.at - a.at);
}
