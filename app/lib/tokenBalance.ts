// Test-dollar balance of a wallet (0 when it has no token account yet). Browser and server.
import { Connection, PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { MINT } from "./chain";

export async function tokenBalanceOf(conn: Connection, owner: PublicKey) {
  try {
    const r = await conn.getTokenAccountBalance(getAssociatedTokenAddressSync(MINT, owner));
    return Number(r.value.uiAmount ?? 0);
  } catch {
    return 0;
  }
}
