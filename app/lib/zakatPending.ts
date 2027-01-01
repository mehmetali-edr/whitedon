// A signed zakat payment whose result or receipt is not settled yet. Kept in this browser per wallet
// and program, so a reload, a second tab or the other payment page cannot start the same payment
// again. The one-time page (/zakat/pay) and the zakat wallet share it. Removed once it is settled.

/** record: the signed record to save (none for a separate payment for oneself); lastValid: its
 *  blockhash limit; quiet: the giver asked to give quietly and it is not marked yet */
export type Pending = { record: object | null; sig: string; label: string; at: number; lastValid?: number; quiet?: boolean };
export type PendingStore = { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void };

export const pendingKey = (wallet: string, program: string) => `whitedon-zakat-pending:${program}:${wallet}`;

export function readPending(s: PendingStore, wallet: string, program: string): Pending | null {
  if (!wallet) return null;
  try {
    const p = JSON.parse(s.getItem(pendingKey(wallet, program)) ?? "null");
    return p && typeof p.sig === "string" && p.sig ? p : null;
  } catch { return null; }
}
export const savePending = (s: PendingStore, wallet: string, program: string, p: Pending) => s.setItem(pendingKey(wallet, program), JSON.stringify(p));
/** Removes it only if it is still the same payment (another tab may have moved on). */
export function clearPending(s: PendingStore, wallet: string, program: string, sig: string) {
  if (readPending(s, wallet, program)?.sig === sig) s.removeItem(pendingKey(wallet, program));
}

/** What Solana says about it: landed, failed, expired (can never land) or unknown (keep waiting). */
export async function askPending(p: Pending): Promise<"landed" | "failed" | "expired" | "unknown"> {
  const j = await fetch(`/api/tx-status?sig=${p.sig}${p.lastValid ? "&lastValid=" + p.lastValid : ""}`, { cache: "no-store" }).then((r) => r.json()).catch(() => null);
  return ["landed", "failed", "expired"].includes(j?.state) ? j.state : "unknown";
}
export const PENDING_TEXT = {
  failed: "That transaction failed on Solana: nothing was paid. You can pay again.",
  expired: "That transaction never reached Solana and can no longer: nothing was paid. You can pay again.",
  unknown: "Solana has no answer for that transaction yet. Check again in a minute before paying again.",
} as const;
