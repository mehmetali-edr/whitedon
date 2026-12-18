// Token balance of a wallet (0 when it has no token account yet). Browser and server.
// Defaults to tUSD; pass a campaign's mint for USDC campaigns.
import { Connection, PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { MINT } from "./chain";

export async function tokenBalanceOf(conn: Connection, owner: PublicKey, mint: PublicKey | string = MINT) {
  try {
    const r = await conn.getTokenAccountBalance(getAssociatedTokenAddressSync(new PublicKey(mint), owner));
    return Number(r.value.uiAmount ?? 0);
  } catch {
    return 0;
  }
}
