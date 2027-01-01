// Token balance of a wallet (0 when it has no token account yet). Browser and server.
// Defaults to tUSD; pass a campaign's mint for USDC campaigns.
import { Connection, PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { MINT } from "./chain";

/** null = could not be read now (never shown as an empty wallet where that would matter) */
export async function tokenBalanceOrNull(conn: Connection, owner: PublicKey, mint: PublicKey | string = MINT): Promise<number | null> {
  try {
    const r = await conn.getTokenAccountBalance(getAssociatedTokenAddressSync(new PublicKey(mint), owner));
    return Number(r.value.uiAmount ?? 0);
  } catch (e) {
    return /could not find account/i.test(String((e as Error)?.message)) ? 0 : null;
  }
}
export const tokenBalanceOf = async (conn: Connection, owner: PublicKey, mint: PublicKey | string = MINT) => (await tokenBalanceOrNull(conn, owner, mint)) ?? 0;
