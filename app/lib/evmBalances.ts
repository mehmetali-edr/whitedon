// Read every coin we can find in an EVM wallet on Ethereum, BNB Chain, Base, Polygon and Arbitrum.
// Keyless by default: the native coin plus the tokens on Uniswap's public token list for that chain,
// read in one Multicall3 call per chunk on public RPCs. With ALCHEMY_API_KEY set, Alchemy lists every
// ERC-20 the wallet holds. Prices from DefiLlama (no key). Read-only; nothing is signed.
import "server-only";
import { EVM_CHAINS, MULTICALL3, decodeBalanceResults, encodeBalanceCalls, fromUnits, type EvmChain } from "./evm";
import type { Coin } from "./walletZakat";

type ListToken = { address: string; symbol: string; name: string; decimals: number };
let tokenList: { at: number; byChain: Map<number, ListToken[]> } | null = null;

async function rpc(url: string, method: string, params: unknown[]) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), cache: "no-store", signal: AbortSignal.timeout(8000) });
  const j = await r.json();
  if (j.error) throw new Error(j.error.message ?? "rpc error");
  return j.result;
}

async function listFor(chainId: number): Promise<ListToken[]> {
  if (!tokenList || Date.now() - tokenList.at > 24 * 3600_000) {
    const j = await (await fetch("https://tokens.uniswap.org", { cache: "no-store", signal: AbortSignal.timeout(8000) })).json();
    const byChain = new Map<number, ListToken[]>();
    for (const t of j.tokens ?? []) byChain.set(t.chainId, [...(byChain.get(t.chainId) ?? []), { address: t.address, symbol: t.symbol, name: t.name, decimals: t.decimals }]);
    tokenList = { at: Date.now(), byChain };
  }
  return tokenList.byChain.get(chainId) ?? [];
}

/** Token balances from the public list, 200 per Multicall3 call. */
async function listBalances(chain: EvmChain, owner: string) {
  const list = await listFor(chain.chainId);
  const out: { token: ListToken; amount: number; listed: boolean }[] = [];
  for (let i = 0; i < list.length; i += 200) {
    const part = list.slice(i, i + 200);
    const res = await rpc(chain.rpc, "eth_call", [{ to: MULTICALL3, data: encodeBalanceCalls(owner, part.map((t) => t.address)) }, "latest"]);
    decodeBalanceResults(res).forEach((raw, k) => { if (raw && raw > BigInt(0)) out.push({ token: part[k], amount: fromUnits(raw, part[k].decimals), listed: true }); });
  }
  return out;
}

/** Every ERC-20 the wallet holds, via Alchemy (only when ALCHEMY_API_KEY is set). */
async function alchemyBalances(chain: EvmChain, owner: string, key: string) {
  const url = `https://${chain.alchemy}.g.alchemy.com/v2/${key}`;
  const list = new Map((await listFor(chain.chainId)).map((t) => [t.address.toLowerCase(), t]));
  const res = await rpc(url, "alchemy_getTokenBalances", [owner, "erc20"]);
  const held = (res.tokenBalances ?? []).filter((b: { tokenBalance: string }) => BigInt(b.tokenBalance ?? "0x0") > BigInt(0)).slice(0, 100);
  const out: { token: ListToken; amount: number; listed: boolean }[] = [];
  for (const b of held) {
    const known = list.get(b.contractAddress.toLowerCase());
    const meta = known ?? (await rpc(url, "alchemy_getTokenMetadata", [b.contractAddress]).catch(() => null));
    if (!meta || meta.decimals == null) continue;
    const token = { address: b.contractAddress, symbol: meta.symbol ?? "", name: meta.name ?? "", decimals: Number(meta.decimals) };
    out.push({ token, amount: fromUnits(BigInt(b.tokenBalance), token.decimals), listed: !!known });
  }
  return out;
}

const priceCache = new Map<string, { price: number; confidence: number; at: number }>();
async function llamaPrices(ids: string[]) {
  const now = Date.now();
  const need = [...new Set(ids)].filter((id) => !(priceCache.get(id) && now - priceCache.get(id)!.at < 5 * 60_000));
  for (let i = 0; i < need.length; i += 60) {
    const part = need.slice(i, i + 60);
    try {
      const j = await (await fetch(`https://coins.llama.fi/prices/current/${part.join(",")}`, { cache: "no-store", signal: AbortSignal.timeout(8000) })).json();
      for (const id of part) {
        const c = j?.coins?.[id];
        priceCache.set(id, { price: c?.price > 0 ? Number(c.price) : 0, confidence: Number(c?.confidence ?? 0), at: now });
      }
    } catch {}
  }
  return priceCache;
}

/** Coins of one EVM address on every supported chain. A chain that fails is reported, not fatal. */
export async function evmCoins(owner: string): Promise<{ coins: Coin[]; failed: string[]; full: boolean }> {
  const key = process.env.ALCHEMY_API_KEY;
  const failed: string[] = [];
  const perChain = await Promise.all(EVM_CHAINS.map(async (chain) => {
    try {
      const [nativeHex, tokens] = await Promise.all([rpc(chain.rpc, "eth_getBalance", [owner, "latest"]), key ? alchemyBalances(chain, owner, key) : listBalances(chain, owner)]);
      return { chain, native: fromUnits(BigInt(nativeHex), 18), tokens };
    } catch {
      failed.push(chain.name);
      return null;
    }
  }));
  const ok = perChain.filter((x) => !!x);
  const ids = ok.flatMap((x) => [x.chain.llamaNative, ...x.tokens.map((t) => `${x.chain.llama}:${t.token.address}`)]);
  const prices = await llamaPrices(ids);
  const coins: Coin[] = [];
  for (const { chain, native, tokens } of ok) {
    if (native > 0) {
      const p = prices.get(chain.llamaNative);
      coins.push({ mint: `${chain.key}:native`, chain: chain.name, amount: native, decimals: 18, symbol: chain.native, name: chain.native, price: p?.price || undefined, verified: true });
    }
    for (const t of tokens) {
      const p = prices.get(`${chain.llama}:${t.token.address}`);
      coins.push({
        mint: `${chain.key}:${t.token.address.toLowerCase()}`, chain: chain.name, amount: t.amount, decimals: t.token.decimals, symbol: t.token.symbol, name: t.token.name,
        price: p?.price || undefined, verified: t.listed, liquidity: p && p.confidence >= 0.9 ? 1_000_000 : 0,
      });
    }
  }
  return { coins, failed, full: !!key };
}
