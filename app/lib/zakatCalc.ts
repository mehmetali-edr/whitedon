// The one zakat calculation both screens use (calculator and zakat wallet), in whole cents.
// Inputs are what the donor declared for one person (kept per person in this browser) plus what
// their wallets hold. Each source is counted once: manual entries are only what is NOT in a wallet
// listed in step 1, and the connected wallet is added only when it is not already listed there.
// Test money (Solana devnet) is left out unless the donor turns it on or uses demo mode.
// The rate (2.5%) and the gold / silver nisab weights are the widely used figures; which nisab to
// use is the donor's choice, not ours.

import type { PriceState } from "./metalPricing";

/** goldG is pure (24-karat) gold, as it always was; gold22G, gold21G and gold18G are grams of that karat.
 *  Saved lists from before karats keep their meaning: their gold counts as pure. */
export type Manual = { goldG: number; gold22G: number; gold21G: number; gold18G: number; silverG: number; cash: number; invest: number; business: number; owed: number; debts: number };
export const EMPTY_MANUAL: Manual = { goldG: 0, gold22G: 0, gold21G: 0, gold18G: 0, silverG: 0, cash: 0, invest: 0, business: 0, owed: 0, debts: 0 };
export const KARATS = [24, 22, 21, 18] as const;
export type Karat = (typeof KARATS)[number];
export const karatKey = (k: Karat): keyof Manual => (k === 24 ? "goldG" : k === 22 ? "gold22G" : k === 21 ? "gold21G" : "gold18G");
/** Pure gold in a weight of the given karat, in whole milligrams: grams × karat / 24. */
export function pureMg(grams: number, karat: Karat): number {
  const mg = Math.round(Math.max(0, Number(grams) || 0) * 1000);
  return Math.round((mg * karat) / 24);
}
/** All the person's gold as pure grams (to the milligram). */
export const pureGoldG = (m: Manual) => KARATS.reduce((t, k) => t + pureMg(m[karatKey(k)] ?? 0, k), 0) / 1000;
const goldNote = (m: Manual) => {
  const parts = KARATS.filter((k) => (m[karatKey(k)] ?? 0) > 0).map((k) => `${m[karatKey(k)]} g ${k}k`);
  const pure = pureGoldG(m);
  return parts.length === 1 && parts[0].endsWith(" 24k") ? `${pure} g` : `${parts.join(" + ") || "0 g"} = ${pure} g pure`;
};
export type Basis = "gold" | "goldTr" | "silver";
export const GOLD_NISAB_G = 85;
export const GOLD_TR_NISAB_G = 80.18;
export const SILVER_NISAB_G = 595;
/** The nisab methods offered side by side, each with where its figure comes from. WhiteDon picks none:
 *  the person (or their scholar) chooses. */
export const NISAB_METHODS: { basis: Basis; metal: "gold" | "silver"; grams: number; label: string; source: string }[] = [
  { basis: "gold", metal: "gold", grams: GOLD_NISAB_G, label: "Gold, 85 g", source: "20 mithqal, the figure most calculators use" },
  { basis: "goldTr", metal: "gold", grams: GOLD_TR_NISAB_G, label: "Gold, 80.18 g (Diyanet, Turkey)", source: "the figure Diyanet İşleri Başkanlığı uses" },
  { basis: "silver", metal: "silver", grams: SILVER_NISAB_G, label: "Silver, 595 g", source: "200 dirhams" },
];
export const methodOf = (b: Basis) => NISAB_METHODS.find((m) => m.basis === b) ?? NISAB_METHODS[0];
export const ASSETS_KEY = "whitedon-my-assets";

/** dollars (as typed) -> whole cents; negatives and junk become 0 */
export const cents = (usd: unknown) => Math.max(0, Math.round((Number(usd) || 0) * 100));
export const usdOf = (c: number) => c / 100;

export type CalcInput = {
  manual: Manual;
  goldUsdPerG: number;
  silverUsdPerG: number;
  basis: Basis;
  /** step 1 wallets, real money, each person's own part already applied (dollars) */
  walletsReal: number;
  /** step 1 wallets on devnet (test money, dollars) */
  walletsTest: number;
  /** test dollars in the connected wallet that are not already in step 1 */
  connectedTest: number;
  /** count test money (off by default; demo mode turns it on) */
  includeTest: boolean;
  /** labelled demo assets (demo mode only), dollars */
  demo?: number;
  /** each metal's price state (lib/metalPricing): only live, manual and demo prices can give a final figure */
  goldState?: PriceState;
  silverState?: PriceState;
  /** older callers: "fallback" = no live price for either metal */
  priceSource?: "pyth" | "coingecko" | "fallback";
  /** wallet coins with no price (not counted) */
  unpriced?: number;
};
export type Row = { key: string; label: string; cents: number; test?: boolean; note?: string };
/** review: assets with no live price, listed but not counted; nisabReview: the nisab itself has no live price.
 *  complete: every metal the result needs has a usable price, so the figure can be final (and fixed for a
 *  period). status: due / below = final; at-least = due, but metal holdings with no price may add to it;
 *  unknown = no final answer (never shown as "no zakat due"). */
export type Calc = { rows: Row[]; assets: number; debts: number; net: number; nisab: number; above: boolean; due: number; testPart: number; review: Row[]; nisabReview: boolean; complete: boolean; missing: ("gold" | "silver")[]; status: "due" | "below" | "at-least" | "unknown" };

/** All amounts in the result are cents. */
export function calcZakat(i: CalcInput): Calc {
  const m = i.manual;
  const rows: Row[] = [
    { key: "gold", label: "Gold", cents: Math.round(pureGoldG(m) * i.goldUsdPerG * 100), note: goldNote(m) },
    { key: "silver", label: "Silver", cents: Math.round(Math.max(0, m.silverG) * i.silverUsdPerG * 100), note: `${m.silverG} g` },
    { key: "cash", label: "Cash and bank", cents: cents(m.cash) },
    { key: "invest", label: "Investments and crypto outside the wallets above", cents: cents(m.invest) },
    { key: "business", label: "Business stock", cents: cents(m.business) },
    { key: "owed", label: "Money owed to you", cents: cents(m.owed) },
    { key: "wallets", label: "My wallets (real money)", cents: cents(i.walletsReal) },
  ];
  if (i.includeTest) {
    rows.push({ key: "walletsTest", label: "My wallets on Solana devnet (test money)", cents: cents(i.walletsTest), test: true });
    rows.push({ key: "connected", label: "Connected wallet: test dollars (tUSD)", cents: cents(i.connectedTest), test: true });
  }
  if (i.demo) rows.push({ key: "demo", label: "Demo assets (labelled test numbers)", cents: cents(i.demo), test: true });
  // each metal on its own: one with no usable price is listed as "needs review" and not counted at a
  // made-up price, and the other metal is not affected
  const ok = (st: PriceState | undefined, p: number) => Number.isFinite(p) && p > 0 && (st === undefined ? i.priceSource !== "fallback" : st === "live" || st === "manual" || st === "demo");
  const usableOf = { gold: ok(i.goldState, i.goldUsdPerG), silver: ok(i.silverState, i.silverUsdPerG) };
  const review: Row[] = [];
  const missing: ("gold" | "silver")[] = [];
  for (const k of ["gold", "silver"] as const) {
    if (usableOf[k]) continue;
    const r = rows.find((x) => x.key === k)!;
    if ((k === "gold" ? pureGoldG(m) : m.silverG) > 0) {
      review.push({ ...r, cents: 0, note: `${r.note}: needs review, no live ${k} price` });
      missing.push(k);
    }
    r.cents = 0;
  }
  if (i.unpriced) review.push({ key: "unpriced", label: `${i.unpriced} wallet coin${i.unpriced === 1 ? "" : "s"} with no price`, cents: 0, note: "needs review, not counted" });
  const shown = rows.filter((r) => r.cents > 0);
  const assets = shown.reduce((t, r) => t + r.cents, 0);
  const debts = cents(m.debts);
  const net = Math.max(0, assets - debts);
  const m0 = methodOf(i.basis);
  // the chosen method's metal needs a usable price, or there is no nisab to compare with
  const nisabReview = !usableOf[m0.metal];
  if (nisabReview && !missing.includes(m0.metal)) missing.push(m0.metal);
  const nisab = nisabReview ? 0 : Math.round(m0.grams * (m0.metal === "gold" ? i.goldUsdPerG : i.silverUsdPerG) * 100);
  const above = nisab > 0 && net >= nisab;
  // 2.5% rounded down to the cent
  const due = above ? Math.floor((net * 25) / 1000) : 0;
  const complete = missing.length === 0;
  const status = nisabReview ? "unknown" : complete ? (above ? "due" : "below") : above ? "at-least" : "unknown";
  return { rows: shown, assets, debts, net, nisab, above, due, testPart: shown.filter((r) => r.test).reduce((t, r) => t + r.cents, 0), review, nisabReview, complete, missing, status };
}

/** Both methods side by side (method, threshold, result), so the person sees the effect of the choice. */
export function compareBases(i: Omit<CalcInput, "basis">) {
  return NISAB_METHODS.map(({ basis, grams, label, source }) => {
    const c = calcZakat({ ...i, basis });
    return { basis, grams, label, source, nisab: c.nisab, above: c.above, due: c.due, status: c.status };
  });
}

/** What a period still needs: the estimate minus verified and declared payments, never below 0. */
export const remainingOf = (estimate: number, paid: number) => Math.max(0, estimate - paid);

/** The stored per-person entry (calculator and zakat wallet read and write the same one). */
/** chosen: the person picked gold or silver themselves; until then WhiteDon shows both and picks none */
export type Saved = { v: Manual; basis: Basis; at?: string; chosen?: boolean };
export function readSaved(raw: string | null): Saved {
  try {
    const s = JSON.parse(raw ?? "null");
    const v = { ...EMPTY_MANUAL };
    for (const k of Object.keys(v) as (keyof Manual)[]) v[k] = Math.max(0, Number(s?.v?.[k]) || 0);
    return { v, basis: s?.basis === "silver" || s?.basis === "goldTr" ? s.basis : "gold", at: typeof s?.at === "string" ? s.at : undefined, chosen: s?.chosen === true };
  } catch {
    return { v: { ...EMPTY_MANUAL }, basis: "gold" };
  }
}
