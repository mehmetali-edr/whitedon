// Exact matching of a zakat receipt to the donation records of its verified transaction (pure).
import { campaignPda } from "./chain";
import type { Split, ZakatState } from "./hawl";

export type DonationRec = { pda: string; campaign: string; donor: string; units: bigint; kind: number };
/** Match splits to donation records exactly; each record used once. Pure (unit-tested). */
export function matchSplits(splits: Split[], recs: DonationRec[], wallet: string, mintOf: (campaign: number) => string | undefined): Split[] {
  const used = new Set<string>();
  const out = splits.map((x) => {
    const want = BigInt(Math.round(x.amount * 1e6));
    const d = recs.find((r) => !used.has(r.pda) && r.donor === wallet && r.campaign === campaignPda(x.campaign).toBase58() && r.kind === (x.kind === "zakat" ? 1 : 0) && r.units === want);
    if (!d) throw new Error(`The payment has no ${x.kind} donation of ${x.amount} to campaign ${x.campaign} from this wallet.`);
    used.add(d.pda);
    return { ...x, donation: d.pda, mint: mintOf(x.campaign) };
  });
  // the transaction must hold no zakat gift of this wallet that the signed record leaves out
  const extra = recs.filter((r) => r.donor === wallet && r.kind === 1 && !used.has(r.pda));
  if (extra.length) throw new Error("The payment holds a zakat donation that is not in the signed record; it is kept for review.");
  return out;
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

// ---- P0-03: one fixed estimate per period ----
/** The version of the calculation an estimate was made with (lib/zakatCalc), kept with the assessment. */
export const CALC_VERSION = "zakatCalc-2026-12-28";
export const FIXED_ESTIMATE = (usd: number) =>
  `This period's estimate is fixed at $${usd.toFixed(2)} since its first payment. It does not change with the wallet balance or a new calculation; a correction needs its own step.`;

/**
 * The estimate a payment or declaration of this period is made against (dollars), or undefined
 * when none is given yet. The FIRST estimate is checked against the declared wealth (at most 2.5%);
 * once fixed, later payments use the fixed one and are not checked against today's balance (paying
 * lowers the balance, and that must not block the rest). A different estimate from the client is
 * refused, never silently stored.
 */
export function lockEstimate(fixed: number | undefined, estimate: number, balance: number): number | undefined {
  const est = c(Math.max(0, estimate || 0));
  if (fixed && fixed > 0) {
    if (est > 0 && Math.abs(est - c(fixed)) >= 1) throw new Error(FIXED_ESTIMATE(fixed));
    return fixed;
  }
  if (est <= 0) return undefined;
  if (est > Math.floor((c(balance) * 25) / 1000) + 1) throw new Error("The estimate is more than 2.5% of the declared wealth.");
  return est / 100;
}

/** Every period of this donor + person, the current one last: what was due, paid, declared and left.
 *  A closed period keeps what was left of it (a new period never hides it). */
export function periodHistory(s: ZakatState) {
  const all = [...(s.periods ?? []), ...(s.hawl ? [s.hawl] : [])];
  return all.map((h, i) => {
    const p = periodSums({ ...s, hawl: h });
    return { n: i + 1, period: h.startTx, startedAt: h.startedAt, closedAt: h.closedAt, current: h === s.hawl, demo: !!h.demo, ...p };
  });
}
