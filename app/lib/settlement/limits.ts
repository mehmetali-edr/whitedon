// R03 live: daily limits for sending card payments to a campaign vault. Pure; the server keeps one
// record per UTC day and reserves under its key lock BEFORE any order is opened or anything is signed.
// An unpaid order holds its amount for 15 minutes only, so nobody can close the day for everyone without paying.
// Counted once per payment (by its confirmed quote), never again on a retry.

export type Limits = { perBrowser: number; perIp: number; siteFils: number };
export const DEFAULT_LIMITS: Limits = { perBrowser: 3, perIp: 6, siteFils: 2_000_000 };
/** The most one payment may send to a campaign vault: AED 1,000 (a larger one stays in dirhams). */
export const VAULT_MAX_FILS = 100_000;
/** An order nobody paid stops holding its part of the day's total after this long. */
export const UNPAID_SECS = 15 * 60;
/**
 * fils: paid (or reserved before open orders were kept apart); open: orders not paid yet, each holding its
 * amount for UNPAID_SECS; released: orders whose hold ended, so a late payment is still counted once.
 * The attempts per browser and network are never given back: opening orders is limited too.
 */
export type DayUse = { day: string; fils: number; byBrowser: Record<string, number>; byIp: Record<string, number>; keys: string[]; open?: Record<string, { fils: number; at: number }>; released?: Record<string, number> };

export const dayOf = (now: number) => new Date(now * 1000).toISOString().slice(0, 10);
export const emptyDay = (day: string): DayUse => ({ day, fils: 0, byBrowser: {}, byIp: {}, keys: [], open: {}, released: {} });

/** Ends the hold of orders that were not paid in time. */
export function releaseUnpaid(use: DayUse, now: number): DayUse {
  const open: NonNullable<DayUse["open"]> = {}, released = { ...use.released };
  for (const [k, o] of Object.entries(use.open ?? {})) if (now - o.at >= UNPAID_SECS) released[k] = o.fils; else open[k] = o;
  return { ...use, open, released };
}
export const openFils = (use: DayUse) => Object.values(use.open ?? {}).reduce((t, o) => t + o.fils, 0);

/** A payment of today was completed: its amount is counted for the day, once, even if its hold had ended. */
export function countPaid(cur: DayUse | null, key: string): DayUse | null {
  const fils = cur?.open?.[key]?.fils ?? cur?.released?.[key];
  if (!cur || fils === undefined) return cur;
  const open = { ...cur.open }, released = { ...cur.released };
  delete open[key]; delete released[key];
  return { ...cur, fils: cur.fils + fils, open, released };
}

/** GUEST_SETTLEMENT_DAILY_AED (whole dirhams) sets the site's daily total; anything unreadable keeps the default. */
export function limitsFrom(env: { GUEST_SETTLEMENT_DAILY_AED?: string }): Limits {
  const n = Number(env.GUEST_SETTLEMENT_DAILY_AED);
  return Number.isInteger(n) && n > 0 && n <= 1_000_000 ? { ...DEFAULT_LIMITS, siteFils: n * 100 } : DEFAULT_LIMITS;
}

const aed = (f: number) => "AED " + (f / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });

/** Reserves one payment in today's use, or says plainly why not. The same key twice is reserved once. */
export function reserve(cur: DayUse | null, r: { key: string; browser: string; ip: string; fils: number; now: number }, l: Limits): { use: DayUse; problem: string | null } {
  const day = dayOf(r.now);
  const use = releaseUnpaid(cur && cur.day === day ? cur : emptyDay(day), r.now);
  const used = use.fils + openFils(use);
  if (use.keys.includes(r.key)) return { use, problem: null };
  const after = "Choose “Keep it in dirhams”, or try again tomorrow.";
  if ((use.byBrowser[r.browser] ?? 0) >= l.perBrowser) return { use, problem: `This browser has sent ${l.perBrowser} card payments to campaign vaults today, the daily limit. ${after}` };
  if ((use.byIp[r.ip] ?? 0) >= l.perIp) return { use, problem: `This network has reached today's limit of ${l.perIp} card payments to campaign vaults. ${after}` };
  if (used + r.fils > l.siteFils) return { use, problem: `Today's total for card payments to campaign vaults is ${aed(l.siteFils)}; ${aed(Math.max(0, l.siteFils - used))} is left. ${after}` };
  return {
    use: { ...use, open: { ...use.open, [r.key]: { fils: r.fils, at: r.now } }, byBrowser: { ...use.byBrowser, [r.browser]: (use.byBrowser[r.browser] ?? 0) + 1 }, byIp: { ...use.byIp, [r.ip]: (use.byIp[r.ip] ?? 0) + 1 }, keys: [...use.keys, r.key] },
    problem: null,
  };
}

/** What is missing in the partner's test wallet for this amount on top of what open orders already hold, or null. */
export function fundsProblem(f: { units: bigint; lamports: number } | null, needUnits: bigint, heldUnits: bigint): string | null {
  if (!f) return null; // not readable now: the check before signing still applies
  return f.units < needUnits + heldUnits || f.lamports < MIN_PARTNER_LAMPORTS ? "The settlement partner's test wallet needs a top-up before it can send this amount. Nothing was charged. Choose “Keep it in dirhams”, a smaller amount, or try again later." : null;
}
/** fees and the donation record's rent, with room: 0.005 SOL */
export const MIN_PARTNER_LAMPORTS = 5_000_000;
