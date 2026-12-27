// Price reference rules: how do we know a price was inflated without hunting for old receipts?
// We compare it with what the platform itself has paid: a price index built from approved
// invoices (all charities, per item + unit), seeded with clearly labelled demo points. During a
// disaster, prices near it surge, so the comparison uses the pre-disaster baseline instead.
// > 20% above the median: flagged with an explanation. > 50%: held until every signer has seen
// the comparison. Large orders need 2-3 supplier quotes; picking a non-lowest quote needs a
// written reason the signers see. Pure (no server code): unit-tested in tests/unit.test.mts.
import { LEAD_ID } from "./catalog";
import prices from "./prices.json";

export type PricePoint = { item: string; unit: string; unitPrice: number; date: string; city?: string; org?: string; source: "invoice" | "seed" | "demo"; ref?: string };
/** seedCount: seed + demo points (sample campaigns), never real purchases; realCount = count − seedCount */
export type IndexStats = { item: string; unit: string; median: number; min: number; max: number; count: number; seedCount: number; demoCount: number; lastDate: string | null };
export type Disaster = { id: string; name: string; start: string; days: number; campaigns: number[]; cities: string[] };
export type PriceLevel = "ok" | "flag" | "hold" | "unknown";
export type PriceCheck = {
  item: string;
  unit: string;
  unitPrice: number;
  basis: "index" | "pre-disaster baseline" | "none";
  stats: IndexStats | null;
  /** The current index too, when the basis is the pre-disaster baseline. */
  current?: IndexStats | null;
  disaster?: string;
  overPct: number;
  level: PriceLevel;
  reason: string;
};

export const FLAG_OVER = 0.2;
export const HOLD_OVER = 0.5;
/** Orders above this total need supplier quotes. */
export const QUOTE_THRESHOLD = 2500;
export const MIN_QUOTES = 2;
export const INDEX_DAYS = 365;
export const BASELINE_DAYS = 180;
const DAY = 86_400_000;

/** Known disasters (demo). Within `days` of `start`, the listed campaigns and cities are priced against the pre-disaster baseline. */
export const DISASTERS: Disaster[] = [{ id: "sample-quake-2026", name: "the sample earthquake (fictional)", start: "2026-11-20", days: 120, campaigns: [LEAD_ID, 1], cities: ["Kestovar"] }];

/** One name per catalogue item (English or Turkish input), else the trimmed lower-case text. */
export function normItem(name: string) {
  const p = prices.items.find((x) => new RegExp(x.match, "i").test(name));
  return p ? p.name : name.trim().replace(/\s+/g, " ").toLowerCase();
}
export function normUnit(u: string) {
  const s = u.trim().toLowerCase().replace(/\s+/g, " ");
  if (/^(pcs?|piece|pieces|unit|units|adet|each|ea)$/.test(s) || !s) return "piece";
  if (/^(m2|m²|sqm|square met(er|re)s?|metrekare)$/.test(s)) return "m²";
  return s;
}

function median(xs: number[]) {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Median/min/max/count of the points for one item + unit, between `from` and `to` (ms). */
export function indexFor(points: PricePoint[], item: string, unit: string, to = Date.now(), from = to - INDEX_DAYS * DAY): IndexStats | null {
  const it = normItem(item);
  const un = normUnit(unit);
  const ps = points.filter((p) => normItem(p.item) === it && normUnit(p.unit) === un && p.unitPrice > 0).filter((p) => {
    const t = Date.parse(p.date);
    return t >= from && t <= to;
  });
  if (!ps.length) return null;
  const v = ps.map((p) => p.unitPrice);
  return {
    item: it,
    unit: un,
    median: r2(median(v)),
    min: r2(Math.min(...v)),
    max: r2(Math.max(...v)),
    count: ps.length,
    seedCount: ps.filter((p) => p.source !== "invoice").length,
    demoCount: ps.filter((p) => p.source === "demo").length,
    lastDate: ps.map((p) => p.date).sort().at(-1) ?? null,
  };
}

/** The disaster a purchase falls under (by campaign or city), if it is inside the surge window. */
export function disasterFor(campaign: number | undefined, city: string | undefined, at = Date.now(), list = DISASTERS) {
  return list.find((d) => {
    const s = Date.parse(d.start);
    return at >= s && at <= s + d.days * DAY && ((campaign !== undefined && d.campaigns.includes(campaign)) || (!!city && d.cities.some((c) => c.toLowerCase() === city.toLowerCase())));
  });
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const money = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Compares a unit price with the index (or, in a disaster's surge window, the pre-disaster baseline). */
export function priceCheck(points: PricePoint[], item: string, unit: string, unitPrice: number, opts: { campaign?: number; city?: string; at?: number; disasters?: Disaster[] } = {}): PriceCheck {
  const at = opts.at ?? Date.now();
  const current = indexFor(points, item, unit, at);
  const d = disasterFor(opts.campaign, opts.city, at, opts.disasters);
  const start = d ? Date.parse(d.start) : 0;
  const stats = d ? indexFor(points, item, unit, start - 1, start - BASELINE_DAYS * DAY) : current;
  const basis: PriceCheck["basis"] = !stats ? "none" : d ? "pre-disaster baseline" : "index";
  const base = { item: normItem(item), unit: normUnit(unit), unitPrice, basis, stats, ...(d ? { current, disaster: d.name } : {}) };
  if (!stats) return { ...base, overPct: 0, level: "unknown", reason: `No price history for ${normItem(item)} per ${normUnit(unit)} yet; the signers check the quotes instead.` };
  const over = unitPrice / stats.median - 1;
  const what = d ? `the pre-disaster median (${money(stats.median)}, ${stats.count} purchases before ${d.name})` : `the platform's median (${money(stats.median)}, ${stats.count} purchases, range ${money(stats.min)}–${money(stats.max)})`;
  const demoOnly = stats.seedCount === stats.count;
  const seedNote = demoOnly ? " Demo data only (seed and sample campaigns), so this is no evidence about the real price." : stats.seedCount ? ` ${stats.seedCount} of the ${stats.count} points are demo data.` : "";
  if (over > HOLD_OVER)
    return { ...base, overPct: r2(over * 100), level: "hold", reason: `${money(unitPrice)} per ${base.unit} is ${pct(over)} above ${what}. Held until every signer has seen the comparison.${seedNote}` };
  if (over > FLAG_OVER)
    return { ...base, overPct: r2(over * 100), level: "flag", reason: `${money(unitPrice)} per ${base.unit} is ${pct(over)} above ${what}. The charity should explain it.${seedNote}` };
  // without real purchases to compare with, a price is not "fine": it is unchecked
  if (demoOnly) return { ...base, overPct: r2(over * 100), level: "unknown", reason: `No real price history for ${base.item} per ${base.unit} yet; the signers check the quotes.${seedNote}` };
  return { ...base, overPct: r2(over * 100), level: "ok", reason: `${money(unitPrice)} per ${base.unit} is ${over > 0 ? pct(over) + " above" : over < 0 ? pct(-over) + " below" : "at"} ${what}.${seedNote}` };
}

export type QuoteIn = { supplier: number; amount: number; sha256?: string };
export type QuoteResult = { ok: boolean; needed: boolean; lowest: number | null; chosenIsLowest: boolean; errors: string[] };

/** Above the threshold: at least MIN_QUOTES quotes (different suppliers, with a file), the chosen one among them, and a reason when it isn't the lowest. */
export function quoteChecks(total: number, chosen: number, quotes: QuoteIn[], reason = "", threshold = QUOTE_THRESHOLD): QuoteResult {
  const needed = total > threshold;
  const errors: string[] = [];
  const valid = quotes.filter((q) => q.amount > 0);
  const lowest = valid.length ? valid.reduce((a, b) => (b.amount < a.amount ? b : a)) : null;
  const mine = valid.find((q) => q.supplier === chosen);
  const chosenIsLowest = !!mine && !!lowest && mine.amount <= lowest.amount;
  if (needed) {
    const suppliers = new Set(valid.map((q) => q.supplier));
    if (suppliers.size < MIN_QUOTES) errors.push(`Orders above $${threshold.toLocaleString("en-US")} need quotes from at least ${MIN_QUOTES} different suppliers.`);
    if (valid.some((q) => !q.sha256)) errors.push("Attach the file of every quote.");
    if (!mine) errors.push("The chosen supplier's own quote must be one of them.");
    else if (Math.abs(mine.amount - total) > Math.max(1, total * 0.01)) errors.push("The order total must match the chosen supplier's quote.");
    if (mine && !chosenIsLowest && reason.trim().length < 15) errors.push("The chosen quote is not the lowest: write why (at least a sentence). The signers will see it.");
  }
  return { ok: errors.length === 0, needed, lowest: lowest ? lowest.amount : null, chosenIsLowest, errors };
}

/** Points the auditor adds for a price check (a hold-level price alone puts the invoice on hold). */
export const pricePoints = (c: PriceCheck) => (c.level === "hold" ? 60 : c.level === "flag" ? 20 : 0);
