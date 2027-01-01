// R03 live: daily limits for sending card payments to a campaign vault. Pure; the server keeps one
// record per UTC day and reserves under its key lock BEFORE any order is opened or anything is signed.
// Counted once per payment (by its confirmed quote), never again on a retry.

export type Limits = { perBrowser: number; perIp: number; siteFils: number };
export const DEFAULT_LIMITS: Limits = { perBrowser: 3, perIp: 6, siteFils: 2_000_000 };
export type DayUse = { day: string; fils: number; byBrowser: Record<string, number>; byIp: Record<string, number>; keys: string[] };

export const dayOf = (now: number) => new Date(now * 1000).toISOString().slice(0, 10);
export const emptyDay = (day: string): DayUse => ({ day, fils: 0, byBrowser: {}, byIp: {}, keys: [] });

/** GUEST_SETTLEMENT_DAILY_AED (whole dirhams) sets the site's daily total; anything unreadable keeps the default. */
export function limitsFrom(env: { GUEST_SETTLEMENT_DAILY_AED?: string }): Limits {
  const n = Number(env.GUEST_SETTLEMENT_DAILY_AED);
  return Number.isInteger(n) && n > 0 && n <= 1_000_000 ? { ...DEFAULT_LIMITS, siteFils: n * 100 } : DEFAULT_LIMITS;
}

const aed = (f: number) => "AED " + (f / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });

/** Reserves one payment in today's use, or says plainly why not. The same key twice is reserved once. */
export function reserve(cur: DayUse | null, r: { key: string; browser: string; ip: string; fils: number; now: number }, l: Limits): { use: DayUse; problem: string | null } {
  const day = dayOf(r.now);
  const use = cur && cur.day === day ? cur : emptyDay(day);
  if (use.keys.includes(r.key)) return { use, problem: null };
  const after = "Choose “Keep it in dirhams”, or try again tomorrow.";
  if ((use.byBrowser[r.browser] ?? 0) >= l.perBrowser) return { use, problem: `This browser has sent ${l.perBrowser} card payments to campaign vaults today, the daily limit. ${after}` };
  if ((use.byIp[r.ip] ?? 0) >= l.perIp) return { use, problem: `This network has reached today's limit of ${l.perIp} card payments to campaign vaults. ${after}` };
  if (use.fils + r.fils > l.siteFils) return { use, problem: `Today's total for card payments to campaign vaults is ${aed(l.siteFils)}; ${aed(Math.max(0, l.siteFils - use.fils))} is left. ${after}` };
  return {
    use: { ...use, fils: use.fils + r.fils, byBrowser: { ...use.byBrowser, [r.browser]: (use.byBrowser[r.browser] ?? 0) + 1 }, byIp: { ...use.byIp, [r.ip]: (use.byIp[r.ip] ?? 0) + 1 }, keys: [...use.keys, r.key] },
    problem: null,
  };
}
