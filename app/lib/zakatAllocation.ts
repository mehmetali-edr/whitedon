// The zakat payment plan (pure, unit-tested): which campaigns get how much, in which token, and what
// the wallet must hold. The pay button, the confirmation, the balance check, the preflight, the
// transaction, the signed record and the receipt check all read the SAME plan, so the amount shown is
// the amount sent. Whole cents throughout; tokens never swap (tUSD and USDC are counted apart).
import { shareOut } from "./fundAccounting";

/** most campaigns one zakat payment can reach (the server refuses more: lib/hawl MAX_SPLITS) */
export const MAX_LINES = 8;

/** "12.34" -> 1234 cents; null for negatives, junk or more than two decimals. Empty = 0. */
export function parseCents(v: unknown): number | null {
  if (v === "" || v === undefined || v === null) return 0;
  const s = typeof v === "number" ? (Number.isFinite(v) ? String(v) : "x") : String(v).trim();
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}
export const centsToUsd = (c: number) => Math.round(c) / 100;

/** What a campaign still needs (cents), never below 0: a campaign at or past its goal needs nothing. */
export const remainingNeed = (goal: number, raised: number) => Math.max(0, Math.round(goal * 100) - Math.round(raised * 100));

export type Candidate = {
  id: number; mint: string; goal: number; raised: number;
  /** on chain, not closed, not past its deadline */
  open: boolean;
  /** a zakat category (the program's rule) */
  zakatCategory: boolean;
  /** run by an organization WhiteDon verified */
  verifiedOrg: boolean;
  /** the charity recorded an eligibility review */
  reviewed: boolean;
  /** a labelled sample campaign (test money, no review): only the demo may suggest it */
  sample: boolean;
};
/** Why a campaign is left out of the automatic split, or null when it may be in it. */
export function autoReason(c: Candidate, demo: boolean): string | null {
  if (!c.open) return "closed or past its deadline";
  if (!c.zakatCategory) return "not a zakat cause";
  if (!c.verifiedOrg) return "organization not verified";
  if (!c.reviewed && !(demo && c.sample)) return c.sample ? "sample campaign with no eligibility review (only suggested in demo)" : "no eligibility review recorded";
  if (remainingNeed(c.goal, c.raised) <= 0) return "goal reached";
  return null;
}

export type Line = { campaign: number; cents: number; mint: string; manual: boolean };
export type Allocation = { lines: Line[]; /** cents no campaign could take (needs smaller than the zakat) */ undistributed: number; /** manual amounts above the total, cents */ over: number };

/**
 * Splits `total` cents: amounts the person typed (`manual`) stay as they are; the rest goes to the
 * other eligible campaigns by what each still needs, never above that need, and only in tokens the
 * wallet holds (`held`, when given). What no campaign can take is reported, not forced on anyone.
 */
export function allocate(total: number, cands: { id: number; need: number; mint: string }[], manual: Record<number, number>, held?: Set<string>): Allocation {
  const fixed = cands.filter((c) => manual[c.id] !== undefined);
  const fixedSum = fixed.reduce((t, c) => t + Math.max(0, manual[c.id]), 0);
  let rest = Math.max(0, total - fixedSum);
  const auto = cands.filter((c) => manual[c.id] === undefined && c.need > 0 && (!held || held.has(c.mint)));
  const got = new Map<number, number>(auto.map((c) => [c.id, 0]));
  // water-filling: share by need, cap at need, give what a capped campaign could not take to the others
  for (let open = auto; rest > 0 && open.length; ) {
    const parts = shareOut(rest, open.map((c) => c.need - got.get(c.id)!));
    let used = 0;
    open.forEach((c, k) => { const take = Math.min(parts[k], c.need - got.get(c.id)!); got.set(c.id, got.get(c.id)! + take); used += take; });
    rest -= used;
    const next = open.filter((c) => got.get(c.id)! < c.need);
    if (used === 0) break;
    open = next;
  }
  const lines = cands.map((c) => ({ campaign: c.id, cents: manual[c.id] !== undefined ? Math.max(0, manual[c.id]) : got.get(c.id) ?? 0, mint: c.mint, manual: manual[c.id] !== undefined }));
  return { lines, undistributed: rest, over: Math.max(0, fixedSum - total) };
}

export type PlanLine = { campaign: number; kind: "zakat" | "sadaqah"; mint: string; cents: number };
export type Plan = {
  lines: PlanLine[];
  totalZakat: number; totalSadaqah: number; total: number;
  perMint: Record<string, number>;
  /** what is left of the period's zakat after this payment (cents, never below 0) */
  remainingAfter: number;
  /** zakat above what is left for the period (cents); needs its own confirmation */
  overpay: number;
  shortfalls: { mint: string; need: number; have: number | null }[];
  /** reasons the payment cannot go ahead; empty = it can */
  errors: string[];
};

/** The one verified payment plan. balances: cents the wallet holds per mint (null/undefined = not read). */
export function buildPlan(p: { zakat: { campaign: number; cents: number; mint: string }[]; sadaqah?: { campaign: number; cents: number; mint?: string } | null; remaining: number; balances: Record<string, number | null | undefined>; overpayConfirmed?: boolean; max?: number }): Plan {
  const errors: string[] = [];
  const lines: PlanLine[] = p.zakat.filter((z) => z.cents > 0).map((z) => ({ campaign: z.campaign, kind: "zakat" as const, mint: z.mint, cents: z.cents }));
  if (p.zakat.some((z) => !Number.isInteger(z.cents) || z.cents < 0)) errors.push("Amounts must be positive dollars with at most two decimals.");
  if (!lines.length) errors.push("Choose at least one zakat amount.");
  const s = p.sadaqah;
  if (s && s.cents < 0) errors.push("The sadaqah amount must be positive.");
  if (s && s.cents > 0 && !s.campaign) errors.push("Choose a campaign for the sadaqah, or set it to 0.");
  if (s && s.cents > 0 && s.campaign && !s.mint) errors.push("The sadaqah campaign is not on chain.");
  if (s && s.cents > 0 && s.campaign && s.mint) lines.push({ campaign: s.campaign, kind: "sadaqah", mint: s.mint, cents: s.cents });
  const max = p.max ?? MAX_LINES;
  if (lines.length > max) errors.push(`One payment can reach at most ${max} campaigns; this one has ${lines.length}. Leave some at 0 and pay them in a second payment.`);
  const totalZakat = lines.filter((l) => l.kind === "zakat").reduce((t, l) => t + l.cents, 0);
  const totalSadaqah = lines.filter((l) => l.kind === "sadaqah").reduce((t, l) => t + l.cents, 0);
  const overpay = Math.max(0, totalZakat - Math.max(0, p.remaining));
  if (overpay > 0 && !p.overpayConfirmed) errors.push(`This is $${(overpay / 100).toFixed(2)} more zakat than is left for this period. Confirm that you mean to give more, or lower an amount.`);
  const perMint: Record<string, number> = {};
  for (const l of lines) perMint[l.mint] = (perMint[l.mint] ?? 0) + l.cents;
  const shortfalls = Object.entries(perMint).map(([mint, need]) => ({ mint, need, have: p.balances[mint] ?? null })).filter((x) => x.have === null || x.have < x.need);
  for (const x of shortfalls) errors.push(x.have === null ? "The wallet balance could not be read for one of the tokens." : `The wallet holds $${(x.have / 100).toFixed(2)} of a token this payment needs $${(x.need / 100).toFixed(2)} of.`);
  return { lines, totalZakat, totalSadaqah, total: totalZakat + totalSadaqah, perMint, remainingAfter: Math.max(0, p.remaining - totalZakat), overpay, shortfalls, errors };
}

/** The record's splits (dollars) from the plan: what the server signs and later reconciles. */
export const planSplits = (plan: Plan) => plan.lines.map((l) => ({ campaign: l.campaign, amount: centsToUsd(l.cents), kind: l.kind }));
/** The transaction's gifts (dollars) from the plan. */
export const planGifts = (plan: Plan) => plan.lines.map((l) => ({ campaignId: l.campaign, amount: centsToUsd(l.cents), kind: l.kind === "zakat" ? 1 : 0 }));
