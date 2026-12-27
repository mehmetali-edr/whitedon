// Exact matching of a zakat receipt to the donation records of its verified transaction (pure).
import { campaignPda } from "./chain";
import type { Split, ZakatState } from "./hawl";

export type DonationRec = { pda: string; campaign: string; donor: string; units: bigint; kind: number };
/** Match splits to donation records exactly; each record used once. Pure (unit-tested). */
export function matchSplits(splits: Split[], recs: DonationRec[], wallet: string, mintOf: (campaign: number) => string | undefined): Split[] {
  const used = new Set<string>();
  return splits.map((x) => {
    const want = BigInt(Math.round(x.amount * 1e6));
    const d = recs.find((r) => !used.has(r.pda) && r.donor === wallet && r.campaign === campaignPda(x.campaign).toBase58() && r.kind === (x.kind === "zakat" ? 1 : 0) && r.units === want);
    if (!d) throw new Error(`The payment has no ${x.kind} donation of ${x.amount} to campaign ${x.campaign} from this wallet.`);
    used.add(d.pda);
    return { ...x, donation: d.pda, mint: mintOf(x.campaign) };
  });
}


const c = (x: number) => Math.round(x * 100);
/** What the current period's estimate, verified and declared payments add up to (dollars). */
export function periodSums(s: ZakatState) {
  const id = s.hawl?.startTx;
  const seen = new Set<string>();
  const mine = id ? s.receipts.filter((r) => r.period === id && !seen.has(r.tx) && (seen.add(r.tx), true)) : [];
  const verified = mine.filter((r) => !r.declared).reduce((t, r) => t + c(r.zakat), 0);
  const declared = mine.filter((r) => r.declared).reduce((t, r) => t + c(r.zakat), 0);
  const estimate = c(s.hawl?.estimate ?? 0);
  return { estimate: estimate / 100, verified: verified / 100, declared: declared / 100, remaining: Math.max(0, estimate - verified - declared) / 100 };
}
