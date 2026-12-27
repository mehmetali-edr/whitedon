// Gold and silver prices, each metal on its own (pure, shared by the server, the calculator and the
// zakat wallet; unit-tested). A metal's price says where it came from and whether it is live, stale
// or missing. Nothing fills a missing price in silently: a fixed price exists only for demo mode,
// labelled "demo", and a price the donor types in is labelled "manual" and kept with the assessment.
export type PriceSource = "pyth" | "coingecko" | "manual" | "demo" | "unavailable";
/** loading = not read yet (the browser); the others say what the price is */
export type PriceState = "loading" | "live" | "stale" | "unavailable" | "manual" | "demo";
export type MetalPrice = {
  usdPerGram: number | null;
  source: PriceSource;
  /** when WhiteDon read it (unix seconds) */
  fetchedAt: number;
  /** when the provider published it, if it says (unix seconds) */
  publishedAt?: number;
  isLive: boolean;
  isStale: boolean;
};
export type Metal = "gold" | "silver";
export type MetalPrices = { gold: MetalPrice; silver: MetalPrice };

export const OZ = 31.1034768;
/** How old a provider's price may be and still count as live. Metal markets close at weekends, so
 *  an oracle price may be up to ~2.5 days old on a Monday morning; CoinGecko's token prices update
 *  within minutes when its feed works. Our 60-second cache is not part of this: it never makes a
 *  price fresher than its publication time. */
export const MAX_AGE: Record<"pyth" | "coingecko", number> = { pyth: 72 * 3600, coingecko: 6 * 3600 };
/** Demo mode only: fixed, labelled prices so the practice cycle works without a price feed. */
export const DEMO_PER_GRAM: Record<Metal, number> = { gold: 3600 / OZ, silver: 42 / OZ };

/** A real, positive, finite number, else null (null, undefined, NaN, Infinity, 0 and negatives are refused). */
export function validPrice(x: unknown): number | null {
  if (x === null || x === undefined || typeof x === "boolean" || x === "") return null;
  const n = typeof x === "number" ? x : Number(x);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export const unavailable = (fetchedAt: number): MetalPrice => ({ usdPerGram: null, source: "unavailable", fetchedAt, isLive: false, isStale: false });

/** One provider's price per troy ounce, checked: invalid = unavailable; older than MAX_AGE = stale. */
export function quote(perOz: unknown, source: "pyth" | "coingecko", fetchedAt: number, publishedAt?: number): MetalPrice {
  const p = validPrice(perOz);
  if (p === null) return unavailable(fetchedAt);
  const pub = validPrice(publishedAt) ?? undefined;
  // a provider without a publication time is taken as published when read (CoinGecko without the field)
  const age = fetchedAt - (pub ?? fetchedAt);
  const isStale = age > MAX_AGE[source] || age < -300;
  return { usdPerGram: p / OZ, source, fetchedAt, ...(pub ? { publishedAt: pub } : {}), isLive: !isStale, isStale };
}

/** For one metal: a live price first (Pyth, then CoinGecko), then a stale one, else unavailable.
 *  The other metal plays no part: a working gold feed never makes a silver price look live. */
export function pick(fetchedAt: number, ...qs: (MetalPrice | null | undefined)[]): MetalPrice {
  const ok = qs.filter((q): q is MetalPrice => !!q && q.usdPerGram !== null);
  return ok.find((q) => q.isLive) ?? ok.find((q) => q.isStale) ?? unavailable(fetchedAt);
}

export function stateOf(p?: MetalPrice | null): PriceState {
  if (!p) return "loading";
  if (p.source === "manual") return "manual";
  if (p.source === "demo") return "demo";
  if (p.usdPerGram === null || p.source === "unavailable") return "unavailable";
  return p.isStale ? "stale" : "live";
}
/** Can a final figure rest on this price? Live, typed in by the donor (manual) or demo. Never stale or missing. */
export const usable = (p?: MetalPrice | null) => !!p && validPrice(p.usdPerGram) !== null && ["live", "manual", "demo"].includes(stateOf(p));

/** A price the donor typed in for a metal with no usable price. A live price always wins. */
export function withManual(p: MetalPrice | null | undefined, manualUsdPerGram: unknown, now: number): MetalPrice | null | undefined {
  const m = validPrice(manualUsdPerGram);
  if (usable(p) || m === null || !p) return p;
  return { usdPerGram: m, source: "manual", fetchedAt: now, isLive: false, isStale: false };
}
/** Demo mode only: a metal with no usable price gets the labelled demo price. */
export function withDemo(p: MetalPrice | null | undefined, metal: Metal, now: number): MetalPrice | null | undefined {
  if (usable(p) || !p) return p;
  return { usdPerGram: DEMO_PER_GRAM[metal], source: "demo", fetchedAt: now, isLive: false, isStale: false };
}

export const STATE_LABEL: Record<PriceState, string> = {
  loading: "loading", live: "live", stale: "stale (not current)", unavailable: "unavailable", manual: "entered by you", demo: "demo price",
};
export function priceLabel(p?: MetalPrice | null) {
  const st = stateOf(p);
  if (!p || st === "loading") return "loading…";
  if (st === "unavailable") return "no price right now";
  const src = p.source === "pyth" ? "Pyth oracle" : p.source === "coingecko" ? "CoinGecko (PAX Gold / Kinesis Silver)" : p.source === "manual" ? "your own entry" : "fixed demo price";
  const at = p.publishedAt ?? p.fetchedAt;
  return `${src} · ${STATE_LABEL[st]}${st === "live" || st === "stale" ? ` · ${new Date(at * 1000).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}` : ""}`;
}
