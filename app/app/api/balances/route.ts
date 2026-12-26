// Read-only coins of one wallet for the multi-wallet zakat estimate, current balances only.
// Solana: SOL plus every SPL and Token-2022 token, priced with Jupiter (no key), then CoinGecko by
// contract; names from Jupiter's token list. Devnet coins are test money: SOL at the SOL price,
// devnet USDC and tUSD at $1, the rest unpriced. EVM (net=evm): native coins and ERC-20s on five
// chains, see lib/evmBalances. Nothing is signed or stored; the address list lives only in the
// donor's browser. These wallets are read, never used to pay.
import { Connection, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { CHAIN, MINT, RPC } from "@/lib/chain";
import { limited } from "@/lib/ratelimit";
import { DEVNET_USDC, SOL_MINT, type Coin } from "@/lib/walletZakat";
import { isEvmAddress, toChecksum } from "@/lib/evm";
import { evmCoins } from "@/lib/evmBalances";

export const dynamic = "force-dynamic";
const MAINNET_RPC = process.env.WHITEDON_MAINNET_RPC || "https://api.mainnet-beta.solana.com";
const TTL = 5 * 60_000;

type Info = { price?: number; symbol?: string; name?: string; verified?: boolean; liquidity?: number; at: number };
const cache = new Map<string, Info>();

async function getJson(url: string) {
  const r = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(6000) });
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}

/** Prices and names for Solana mainnet mints, cached for five minutes. */
async function priceMints(mints: string[]): Promise<Map<string, Info>> {
  const now = Date.now();
  const need = [...new Set(mints)].filter((m) => !(cache.get(m) && now - cache.get(m)!.at < TTL));
  for (let i = 0; i < need.length; i += 50) {
    const part = need.slice(i, i + 50);
    const got = new Map<string, Info>(part.map((m) => [m, { at: now }]));
    try {
      const p = await getJson(`https://lite-api.jup.ag/price/v3?ids=${part.join(",")}`);
      for (const m of part) if (p?.[m]?.usdPrice > 0) Object.assign(got.get(m)!, { price: Number(p[m].usdPrice), liquidity: Number(p[m].liquidity ?? 0) });
    } catch {}
    try {
      const t = await getJson(`https://lite-api.jup.ag/tokens/v2/search?query=${part.join(",")}`);
      for (const x of Array.isArray(t) ? t : []) {
        const g = got.get(x.id);
        if (g) Object.assign(g, { symbol: x.symbol, name: x.name, verified: !!x.isVerified, liquidity: g.liquidity ?? Number(x.liquidity ?? 0) });
      }
    } catch {}
    const missing = part.filter((m) => !got.get(m)!.price);
    if (missing.length) {
      try {
        const cg = await getJson(`https://api.coingecko.com/api/v3/simple/token_price/solana?contract_addresses=${missing.join(",")}&vs_currencies=usd`);
        for (const m of missing) {
          const v = cg?.[m]?.usd ?? cg?.[m.toLowerCase()]?.usd;
          if (v > 0) got.get(m)!.price = Number(v);
        }
      } catch {}
    }
    for (const [m, v] of got) cache.set(m, v);
  }
  return new Map(mints.map((m) => [m, cache.get(m) ?? { at: now }]));
}

async function tokensOf(conn: Connection, owner: PublicKey) {
  const all = new Map<string, { amount: number; decimals: number }>();
  for (const programId of [TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID]) {
    const r = await conn.getParsedTokenAccountsByOwner(owner, { programId });
    for (const a of r.value) {
      const info = a.account.data.parsed.info;
      const amount = Number(info.tokenAmount.uiAmount ?? 0);
      if (!amount) continue;
      const prev = all.get(info.mint);
      all.set(info.mint, { amount: (prev?.amount ?? 0) + amount, decimals: Number(info.tokenAmount.decimals) });
    }
  }
  return all;
}

const byValue = (a: Coin, b: Coin) => (b.price ?? 0) * b.amount - (a.price ?? 0) * a.amount;

export async function GET(req: Request) {
  const rl = limited(req, "balances", 30, 60);
  if (rl) return rl;
  const u = new URL(req.url);
  const n = u.searchParams.get("net");
  const raw = (u.searchParams.get("address") ?? "").trim();

  if (n === "evm") {
    if (!isEvmAddress(raw)) return Response.json({ ok: false, error: "Not an EVM address (0x…)" }, { status: 400 });
    try {
      const r = await evmCoins(toChecksum(raw));
      r.coins.sort(byValue);
      return Response.json({ ok: true, net: "evm", ...r });
    } catch (e) {
      return Response.json({ ok: false, net: "evm", error: "Could not read: " + (e as Error).message.slice(0, 120) }, { status: 502 });
    }
  }

  const net = n === "mainnet" ? "mainnet" : "devnet";
  let owner: PublicKey;
  try { owner = new PublicKey(raw); } catch { return Response.json({ ok: false, error: "Not a Solana address" }, { status: 400 }); }
  const conn = new Connection(net === "mainnet" ? MAINNET_RPC : RPC || CHAIN.rpc, "confirmed");
  try {
    const [lamports, tokens] = await Promise.all([conn.getBalance(owner), tokensOf(conn, owner)]);
    const sol = lamports / LAMPORTS_PER_SOL;
    const solInfo = (await priceMints([SOL_MINT])).get(SOL_MINT)!;
    const coins: Coin[] = [];
    if (sol > 0) coins.push({ mint: "SOL", amount: sol, decimals: 9, symbol: "SOL", name: "Solana", price: solInfo.price, verified: true, test: net === "devnet" });
    if (net === "mainnet") {
      const info = await priceMints([...tokens.keys()]);
      for (const [mint, t] of tokens) {
        const i = info.get(mint)!;
        coins.push({ mint, ...t, symbol: i.symbol, name: i.name, price: i.price, verified: i.verified, liquidity: i.liquidity });
      }
    } else {
      const tusd = MINT.toBase58();
      for (const [mint, t] of tokens) {
        const usd = mint === DEVNET_USDC || mint === tusd;
        coins.push({ mint, ...t, symbol: mint === DEVNET_USDC ? "USDC" : mint === tusd ? "tUSD" : undefined, name: usd ? "test dollars" : undefined, price: usd ? 1 : undefined, verified: usd, test: true });
      }
    }
    coins.sort(byValue);
    return Response.json({ ok: true, net, coins });
  } catch (e) {
    return Response.json({ ok: false, net, error: `Could not read ${net}: ${(e as Error).message.slice(0, 120)}` }, { status: 502 });
  }
}
