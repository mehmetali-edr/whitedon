// Exchange rates for display: the European Central Bank's reference rates (via frankfurter.dev,
// no key). Cached an hour. When they cannot be read the result says so and amounts stay in dollars:
// no made-up rate is ever used.
import "server-only";
import type { FxTable } from "./currency";

let cache: { at: number; v: FxTable } | null = null;
export async function fxRates(): Promise<FxTable | null> {
  if (cache && Date.now() - cache.at < 3_600_000) return cache.v;
  try {
    const r = await fetch("https://api.frankfurter.dev/v1/latest?base=USD&symbols=TRY,EUR,GBP", { cache: "no-store", signal: AbortSignal.timeout(5000) });
    const j = await r.json();
    if (!r.ok || !j.rates) throw new Error("no rates");
    const v: FxTable = { rates: { TRY: j.rates.TRY, EUR: j.rates.EUR, GBP: j.rates.GBP }, date: String(j.date), source: "the European Central Bank reference rate (via frankfurter.dev)" };
    cache = { at: Date.now(), v };
    return v;
  } catch {
    return cache?.v ?? null;
  }
}
