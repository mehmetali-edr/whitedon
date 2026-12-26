// Multi-wallet zakat: the donor lists wallet addresses (read-only, kept in their browser) and we read
// SOL and USDC on Solana. Mainnet balances are real money and count toward zakat; devnet balances
// (SOL, USDC, WhiteDon's tUSD) are test money, shown apart and counted only if the donor asks,
// for the demo. Everything is an estimate. Pure functions, unit-tested.
export type Net = "mainnet" | "devnet";
export type WalletEntry = { address: string; net: Net; label?: string };
export type Balances = { sol: number; usdc: number; tusd: number };
export type WalletRead = WalletEntry & { ok: boolean; bal?: Balances; error?: string };

export const MAINNET_USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const DEVNET_USDC = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";

/** A Solana address: base58, 32 to 44 characters. The server checks it properly. */
export const looksLikeAddress = (s: string) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s.trim());

/** Add a wallet unless that address and network are already listed. At most 10 wallets. */
export function addWallet(list: WalletEntry[], w: WalletEntry): WalletEntry[] {
  const address = w.address.trim();
  if (!looksLikeAddress(address)) return list;
  if (list.some((x) => x.address === address && x.net === w.net)) return list;
  return [...list, { ...w, address }].slice(0, 10);
}

/** Dollar value of one wallet; SOL counts only when a price is known. */
export function walletUsd(b: Balances, solUsd: number | null): { usd: number; solCounted: boolean } {
  const sol = solUsd && solUsd > 0 ? b.sol * solUsd : 0;
  return { usd: round2(sol + b.usdc + b.tusd), solCounted: !!(solUsd && solUsd > 0) || b.sol === 0 };
}

/** Totals across wallets: real (mainnet) and test (devnet) kept apart. */
export function walletTotals(reads: WalletRead[], solUsd: number | null, includeTest: boolean) {
  let real = 0, test = 0, missingPrice = false;
  for (const r of reads) {
    if (!r.ok || !r.bal) continue;
    const v = walletUsd(r.net === "mainnet" ? { ...r.bal, tusd: 0 } : r.bal, solUsd);
    if (!v.solCounted) missingPrice = true;
    if (r.net === "mainnet") real += v.usd;
    else test += v.usd;
  }
  real = round2(real);
  test = round2(test);
  return { real, test, counted: round2(real + (includeTest ? test : 0)), missingPrice };
}

const round2 = (n: number) => Math.round(n * 100) / 100;
