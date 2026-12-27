// Showing US-dollar amounts in TRY, EUR or GBP (pure, unit-tested). A rate is always shown with
// its source and date, and a report keeps the rate it was made with: old reports are never
// restated at today's rate. Without a rate the amount stays in dollars.
export const CURRENCIES = ["USD", "TRY", "EUR", "GBP"] as const;
export type Currency = (typeof CURRENCIES)[number];
export const CURRENCY_KEY = "whitedon-currency";
/** One valuation's rate: units of `currency` per US dollar. */
export type FxSnap = { currency: Currency; rate: number; date: string; source: string };
export type FxTable = { rates: Partial<Record<Currency, number>>; date: string; source: string };

export function snapOf(t: FxTable | null | undefined, c: Currency): FxSnap | null {
  if (c === "USD") return { currency: "USD", rate: 1, date: t?.date ?? "", source: "" };
  const r = t?.rates[c];
  return r && r > 0 ? { currency: c, rate: r, date: t!.date, source: t!.source } : null;
}

const SYMBOL: Record<Currency, string> = { USD: "$", TRY: "₺", EUR: "€", GBP: "£" };
export function money(usd: number, s: FxSnap | null, digits = 2) {
  const c = s?.currency ?? "USD";
  const v = usd * (s?.rate ?? 1);
  const loc = c === "TRY" ? "tr-TR" : c === "EUR" ? "de-DE" : c === "GBP" ? "en-GB" : "en-US";
  return SYMBOL[c] + v.toLocaleString(loc, { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
/** "$100.00 (≈ ₺5,160.40 at the ECB rate of 2026-12-24)", or just dollars without a rate. */
export function both(usd: number, s: FxSnap | null) {
  const d = money(usd, null);
  if (!s || s.currency === "USD") return d;
  return `${d} (≈ ${money(usd, s)} at ${s.source.split(" (")[0]} of ${s.date})`;
}
export const rateLine = (s: FxSnap | null) => (!s || s.currency === "USD" ? "" : `1 USD = ${s.rate} ${s.currency}, ${s.source}, ${s.date}`);
