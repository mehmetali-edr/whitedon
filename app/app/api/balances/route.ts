// Read-only balances for the multi-wallet zakat estimate: SOL and USDC on Solana mainnet (public RPC)
// or SOL, USDC and tUSD on devnet. Nothing is signed and nothing is stored; the address list lives
// only in the donor's browser. Mainnet is read, never used to pay.
import { Connection, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { CHAIN, MINT, RPC } from "@/lib/chain";
import { limited } from "@/lib/ratelimit";
import { DEVNET_USDC, MAINNET_USDC } from "@/lib/walletZakat";

export const dynamic = "force-dynamic";
const MAINNET_RPC = process.env.WHITEDON_MAINNET_RPC || "https://api.mainnet-beta.solana.com";

async function tokenBalance(conn: Connection, owner: PublicKey, mint: string) {
  const r = await conn.getParsedTokenAccountsByOwner(owner, { mint: new PublicKey(mint) });
  return r.value.reduce((t, a) => t + Number(a.account.data.parsed.info.tokenAmount.uiAmount ?? 0), 0);
}

let solPrice: { usd: number; at: number } | null = null;
async function solUsd(): Promise<number | null> {
  if (solPrice && Date.now() - solPrice.at < 5 * 60_000) return solPrice.usd;
  try {
    const r = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd", { cache: "no-store", signal: AbortSignal.timeout(5000) });
    const usd = Number((await r.json())?.solana?.usd);
    if (usd > 0) { solPrice = { usd, at: Date.now() }; return usd; }
  } catch {}
  return solPrice?.usd ?? null;
}

export async function GET(req: Request) {
  const rl = limited(req, "balances", 30, 60);
  if (rl) return rl;
  const u = new URL(req.url);
  const net = u.searchParams.get("net") === "mainnet" ? "mainnet" : "devnet";
  let owner: PublicKey;
  try { owner = new PublicKey(u.searchParams.get("address") ?? ""); } catch { return Response.json({ ok: false, error: "Not a Solana address" }, { status: 400 }); }
  const conn = new Connection(net === "mainnet" ? MAINNET_RPC : RPC || CHAIN.rpc, "confirmed");
  try {
    const [lamports, usdc, tusd, price] = await Promise.all([
      conn.getBalance(owner),
      tokenBalance(conn, owner, net === "mainnet" ? MAINNET_USDC : DEVNET_USDC),
      net === "devnet" ? tokenBalance(conn, owner, MINT.toBase58()) : Promise.resolve(0),
      solUsd(),
    ]);
    return Response.json({ ok: true, net, bal: { sol: lamports / LAMPORTS_PER_SOL, usdc, tusd }, solUsd: price });
  } catch (e) {
    return Response.json({ ok: false, net, error: `Could not read ${net}: ${(e as Error).message.slice(0, 120)}` }, { status: 502 });
  }
}
