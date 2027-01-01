// Multi-wallet zakat: the donor lists wallet addresses (read-only, kept in their browser) and we read
// every coin in them: on Solana SOL plus all SPL and Token-2022 tokens; on EVM chains (Ethereum, BNB,
// Base, Polygon, Arbitrum) the native coin and ERC-20 tokens, current balances only (zakat is due on
// holdings, not on profit). Mainnet coins are priced at today's price and count as real money; devnet
// coins are test money, shown apart. Coins we cannot price, that look like spam, that are worth less
// than a dollar, or that are NFTs are listed apart and only counted when the donor ticks them.
// Everything is an estimate. Pure functions, unit-tested.
import { isEvmAddress } from "./evm";

/** mainnet and evm are real money; devnet is Solana test money. */
export type Net = "mainnet" | "devnet" | "evm";
/** share: only this many dollars of the wallet belong to this person (shared wallets, see lib/people). */
export type WalletEntry = { address: string; net: Net; label?: string; share?: number };

/** One coin in a wallet, as the server reads and prices it. SOL uses mint "SOL". */
export type Coin = {
  mint: string;
  /** EVM: which chain the coin is on (Ethereum, BNB Chain, Base…). */
  chain?: string;
  amount: number;
  decimals: number;
  symbol?: string;
  name?: string;
  /** US dollars per coin, when a price source knows it. */
  price?: number;
  verified?: boolean;
  /** Market liquidity in dollars (Jupiter), when known. */
  liquidity?: number;
  /** Test money on devnet (devnet USDC, WhiteDon's tUSD): valued at $1, but test. */
  test?: boolean;
};
export type WalletRead = WalletEntry & { ok: boolean; coins?: Coin[]; error?: string; failed?: string[] };

export const SOL_MINT = "So11111111111111111111111111111111111111112";
export const MAINNET_USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const DEVNET_USDC = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";

/** Below this a coin is dust: listed, not counted unless ticked. */
export const DUST_USD = 1;
/** A coin that is not verified and trades with less liquidity than this is treated as possible spam. */
export const MIN_LIQUIDITY = 10_000;
const SPAM_WORDS = /https?:|www\.|\.com|\.io|\.xyz|claim|airdrop|reward|visit|free|gift|voucher|bonus/i;

/** A Solana address: base58, 32 to 44 characters. The server checks it properly. */
export const looksLikeSolana = (s: string) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s.trim());
/** Which kind of wallet an address is: Solana (Phantom, Solflare…) or EVM (MetaMask, Trust…). */
export const addressKind = (s: string): "solana" | "evm" | null => (isEvmAddress(s) ? "evm" : looksLikeSolana(s) ? "solana" : null);
export const looksLikeAddress = (s: string) => addressKind(s) !== null;

/** One spelling per wallet: an EVM address is the same wallet in any letter case; Solana's is not. */
export const normalAddress = (s: string) => (isEvmAddress(s) ? s.trim().toLowerCase() : s.trim());
/** A saved list with one entry per wallet (older lists may hold the same EVM wallet twice). */
export function normalList<T extends { address: string; net: string }>(list: T[]): T[] {
  const seen = new Set<string>();
  return list.flatMap((w) => {
    const address = normalAddress(String(w.address)), k = w.net + ":" + address;
    if (seen.has(k)) return [];
    seen.add(k);
    return [{ ...w, address }];
  });
}

/** Add a wallet unless that address and network are already listed. At most 10 wallets. */
export function addWallet(list: WalletEntry[], w: WalletEntry): WalletEntry[] {
  const address = normalAddress(w.address);
  const kind = addressKind(address);
  if (!kind || (kind === "evm") !== (w.net === "evm")) return list;
  if (list.some((x) => normalAddress(x.address) === address && x.net === w.net)) return list;
  return [...list, { ...w, address }].slice(0, 10);
}

export type CoinClass = "counted" | "unpriced" | "spam" | "dust" | "nft";

export const isNft = (c: Coin) => c.decimals === 0 && c.amount === 1 && c.mint !== "SOL";
export const coinUsd = (c: Coin) => (c.price && c.price > 0 ? round2(c.amount * c.price) : 0);

/** Where a coin goes: counted, or one of the "not counted, check yourself" groups. */
export function classify(c: Coin): CoinClass {
  if (isNft(c)) return "nft";
  if (!(c.price && c.price > 0)) return "unpriced";
  const label = `${c.name ?? ""} ${c.symbol ?? ""}`;
  if (!c.test && c.mint !== "SOL" && c.mint !== SOL_MINT && (SPAM_WORDS.test(label) || (!c.verified && (c.liquidity ?? 0) < MIN_LIQUIDITY))) return "spam";
  if (coinUsd(c) < DUST_USD) return "dust";
  return "counted";
}

/** Key for the donor's per-coin choice: same coin in two wallets is decided once. */
export const coinKey = (net: Net, mint: string) => net + ":" + mint;

/** Totals: real (mainnet) and test (devnet) apart. `picked` holds coins the donor ticked in.
 *  `own` turns a wallet's counted value into the part that belongs to this person (shared wallets). */
export function walletTotals(reads: WalletRead[], picked: Record<string, boolean>, includeTest: boolean, own?: (r: WalletRead, value: number) => number) {
  let real = 0, test = 0;
  const left: { net: Net; wallet: string; coin: Coin; cls: Exclude<CoinClass, "counted">; usd: number }[] = [];
  for (const r of reads) {
    if (!r.ok || !r.coins) continue;
    let value = 0;
    for (const coin of r.coins) {
      const cls = classify(coin);
      const usd = coinUsd(coin);
      const on = cls === "counted" ? picked[coinKey(r.net, coin.mint)] !== false : picked[coinKey(r.net, coin.mint)] === true && usd > 0;
      if (cls !== "counted") left.push({ net: r.net, wallet: r.address, coin, cls, usd });
      if (on) value += usd;
    }
    const mine = own ? own(r, value) : value;
    if (r.net !== "devnet") real += mine;
    else test += mine;
  }
  real = round2(real);
  test = round2(test);
  return { real, test, counted: round2(real + (includeTest ? test : 0)), left };
}

const round2 = (n: number) => Math.round(n * 100) / 100;
