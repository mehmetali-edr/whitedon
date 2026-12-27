// Gold and silver prices for the nisab, each metal read on its own (lib/metalPricing has the rules):
// Pyth (Hermes, the same feeds Solana programs read) first, then CoinGecko (PAX Gold / Kinesis
// Silver, each backed by one troy ounce). A metal neither gives is "unavailable": no made-up price
// is ever shown as live. Each answer is checked (HTTP status, JSON, a real positive number) and
// dated by its provider. Cached 60 s; the cache never makes a price newer than its publication time.
import "server-only";
import { pick, quote, type Metal, type MetalPrice, type MetalPrices } from "./metalPricing";
export type { MetalPrice };

const FEEDS: Record<Metal, string> = {
  gold: "765d2ba906dbc32ca17cc11f5310a89e9ee1f6420508c63861f2f8ba4ee34bb2", // Metal.XAU/USD
  silver: "f2fb02c32b055c805e7238d628e5e9dadef274376114eb1f012337cabe93871e", // Metal.XAG/USD
};
const COINS: Record<Metal, string> = { gold: "pax-gold", silver: "kinesis-silver" };

let cache: { at: number; v: MetalPrices } | null = null;

async function getJson(url: string): Promise<unknown | null> {
  try {
    const r = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(5000) });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null; // network error, timeout or invalid JSON: this provider has no price now
  }
}

type PythParsed = { id: string; price?: { price?: unknown; expo?: unknown; publish_time?: unknown } };
export async function pyth(now: number): Promise<Record<Metal, MetalPrice | null>> {
  const q = Object.values(FEEDS).map((id) => "ids[]=" + id).join("&");
  const j = (await getJson(`https://hermes.pyth.network/v2/updates/price/latest?${q}&parsed=true`)) as { parsed?: PythParsed[] } | null;
  const one = (m: Metal) => {
    const p = Array.isArray(j?.parsed) ? j!.parsed.find((x) => x?.id === FEEDS[m])?.price : undefined;
    if (!p) return null;
    const v = Number(p.price) * 10 ** Number(p.expo);
    return quote(v, "pyth", now, Number(p.publish_time));
  };
  return { gold: one("gold"), silver: one("silver") };
}

export async function coingecko(now: number): Promise<Record<Metal, MetalPrice | null>> {
  const j = (await getJson(`https://api.coingecko.com/api/v3/simple/price?ids=${COINS.gold},${COINS.silver}&vs_currencies=usd&include_last_updated_at=true`)) as Record<string, { usd?: unknown; last_updated_at?: unknown }> | null;
  const one = (m: Metal) => {
    const x = j && typeof j === "object" ? j[COINS[m]] : undefined;
    return x ? quote(x.usd, "coingecko", now, Number(x.last_updated_at) || undefined) : null;
  };
  return { gold: one("gold"), silver: one("silver") };
}

export async function metalPrices(): Promise<MetalPrices> {
  if (cache && Date.now() - cache.at < 60_000) return cache.v;
  const now = Math.floor(Date.now() / 1000);
  const p = await pyth(now);
  // CoinGecko only for a metal Pyth gave no live price for
  const c = p.gold?.isLive && p.silver?.isLive ? { gold: null, silver: null } : await coingecko(now);
  const v: MetalPrices = { gold: pick(now, p.gold, c.gold), silver: pick(now, p.silver, c.silver) };
  cache = { at: Date.now(), v };
  return v;
}
