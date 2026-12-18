// Gold and silver prices for the nisab: Pyth (Hermes, the same feeds Solana programs read; its
// price endpoints may need an access key) first,
// then CoinGecko (PAX Gold / Kinesis Silver, each backed by one troy ounce), then a labelled
// fixed demo price. Cached 60 s.
import "server-only";

export type MetalPrice = { usdPerGram: number; source: "pyth" | "coingecko" | "fallback"; at: number };
const OZ = 31.1034768;
const FEEDS = {
  gold: "765d2ba906dbc32ca17cc11f5310a89e9ee1f6420508c63861f2f8ba4ee34bb2", // Metal.XAU/USD
  silver: "f2fb02c32b055c805e7238d628e5e9dadef274376114eb1f012337cabe93871e", // Metal.XAG/USD
};
const FALLBACK = { gold: 3600 / OZ, silver: 42 / OZ };

let cache: { at: number; v: { gold: MetalPrice; silver: MetalPrice } } | null = null;

async function pyth(): Promise<{ gold: number; silver: number } | null> {
  try {
    const q = Object.values(FEEDS).map((id) => "ids[]=" + id).join("&");
    const r = await fetch(`https://hermes.pyth.network/v2/updates/price/latest?${q}&parsed=true`, { cache: "no-store", signal: AbortSignal.timeout(5000) });
    const j = await r.json();
    const get = (id: string) => {
      const p = j.parsed?.find((x: { id: string }) => x.id === id)?.price;
      return p ? Number(p.price) * 10 ** Number(p.expo) : 0;
    };
    const gold = get(FEEDS.gold), silver = get(FEEDS.silver);
    return gold > 0 && silver > 0 ? { gold, silver } : null;
  } catch {
    return null;
  }
}

async function coingecko(): Promise<{ gold: number; silver: number } | null> {
  try {
    const r = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=pax-gold,kinesis-silver&vs_currencies=usd", { cache: "no-store", signal: AbortSignal.timeout(5000) });
    const j = await r.json();
    const gold = Number(j["pax-gold"]?.usd), silver = Number(j["kinesis-silver"]?.usd);
    return gold > 0 ? { gold, silver: silver > 0 ? silver : FALLBACK.silver * OZ } : null;
  } catch {
    return null;
  }
}

export async function metalPrices() {
  if (cache && Date.now() - cache.at < 60_000) return cache.v;
  const at = Math.floor(Date.now() / 1000);
  const p = await pyth();
  const c = p ? null : await coingecko();
  const src = p ? "pyth" : c ? "coingecko" : "fallback";
  const oz = p ?? c ?? { gold: FALLBACK.gold * OZ, silver: FALLBACK.silver * OZ };
  const v = { gold: { usdPerGram: oz.gold / OZ, source: src, at }, silver: { usdPerGram: oz.silver / OZ, source: src, at } } as { gold: MetalPrice; silver: MetalPrice };
  cache = { at: Date.now(), v };
  return v;
}
