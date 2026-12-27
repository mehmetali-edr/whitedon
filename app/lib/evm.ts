// EVM wallets (MetaMask, Trust, Rabby…) for the zakat estimate: address checks and the Multicall3
// encoding used to read many token balances in one call on public RPCs. Pure, unit-tested.
import { keccak_256 } from "@noble/hashes/sha3";

export type EvmChain = { key: string; chainId: number; name: string; rpc: string; native: string; llamaNative: string; llama: string; alchemy: string };
export const EVM_CHAINS: EvmChain[] = [
  { key: "eth", chainId: 1, name: "Ethereum", rpc: "https://ethereum-rpc.publicnode.com", native: "ETH", llamaNative: "coingecko:ethereum", llama: "ethereum", alchemy: "eth-mainnet" },
  { key: "bsc", chainId: 56, name: "BNB Chain", rpc: "https://bsc-rpc.publicnode.com", native: "BNB", llamaNative: "coingecko:binancecoin", llama: "bsc", alchemy: "bnb-mainnet" },
  { key: "base", chainId: 8453, name: "Base", rpc: "https://base-rpc.publicnode.com", native: "ETH", llamaNative: "coingecko:ethereum", llama: "base", alchemy: "base-mainnet" },
  { key: "polygon", chainId: 137, name: "Polygon", rpc: "https://polygon-bor-rpc.publicnode.com", native: "POL", llamaNative: "coingecko:polygon-ecosystem-token", llama: "polygon", alchemy: "polygon-mainnet" },
  { key: "arbitrum", chainId: 42161, name: "Arbitrum", rpc: "https://arbitrum-one-rpc.publicnode.com", native: "ETH", llamaNative: "coingecko:ethereum", llama: "arbitrum", alchemy: "arb-mainnet" },
];

export const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11";

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

/** EIP-55 checksum form of an address. */
export function toChecksum(addr: string): string {
  const a = addr.toLowerCase().replace(/^0x/, "");
  const h = hex(keccak_256(new TextEncoder().encode(a)));
  return "0x" + [...a].map((c, i) => (parseInt(h[i], 16) >= 8 ? c.toUpperCase() : c)).join("");
}

/** 0x + 40 hex. Mixed case must match the EIP-55 checksum; all lower or all upper is accepted. */
export function isEvmAddress(s: string): boolean {
  const a = s.trim();
  if (!/^0x[0-9a-fA-F]{40}$/.test(a)) return false;
  const body = a.slice(2);
  if (body === body.toLowerCase() || body === body.toUpperCase()) return true;
  return toChecksum(a) === a;
}

const word = (n: number | bigint) => BigInt(n).toString(16).padStart(64, "0");
const addrWord = (a: string) => a.toLowerCase().replace(/^0x/, "").padStart(64, "0");

/** Calldata for Multicall3.aggregate3(Call3[]) where each call is token.balanceOf(owner). */
export function encodeBalanceCalls(owner: string, tokens: string[]): string {
  const call = "70a08231" + addrWord(owner); // balanceOf(address): 36 bytes
  const padded = call + "0".repeat(128 - call.length); // to 64 bytes
  const n = tokens.length;
  const tupleSize = 32 * 3 + 32 + 64; // target, allowFailure, offset, bytes length, bytes (64)
  let out = "82ad56cb" + word(0x20) + word(n);
  for (let i = 0; i < n; i++) out += word(n * 32 + i * tupleSize);
  for (const t of tokens) out += addrWord(t) + word(1) + word(0x60) + word(36) + padded;
  return "0x" + out;
}

/** Decode aggregate3's (bool success, bytes returnData)[]: one balance per call, null when it failed. */
export function decodeBalanceResults(data: string): (bigint | null)[] {
  const d = data.replace(/^0x/, "");
  const at = (byte: number) => BigInt("0x" + (d.slice(byte * 2, byte * 2 + 64) || "0"));
  const arr = Number(at(0));
  const n = Number(at(arr));
  const base = arr + 32;
  const out: (bigint | null)[] = [];
  for (let i = 0; i < n; i++) {
    const t = base + Number(at(base + i * 32));
    const ok = at(t) === BigInt(1);
    const bytesAt = t + Number(at(t + 32));
    const len = Number(at(bytesAt));
    out.push(ok && len >= 32 ? at(bytesAt + 32) : null);
  }
  return out;
}

/** Turn a raw integer balance into a decimal number. */
export const fromUnits = (raw: bigint, decimals: number) => Number(raw) / 10 ** decimals;
