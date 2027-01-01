// The hawl checkpoint rule, shared by the server (which applies it) and the zakat wallet (which warns
// before the person signs a checkpoint that would end their year).
import type { Madhhab } from "./hawl";

/** Shafi'i and Hanbali: below nisab during the year stops the hawl. Hanafi: only a total loss does. */
export const endsHawl = (madhhab: Madhhab, balance: number, nisab: number) => (madhhab === "hanafi" ? balance <= 0 : balance < nisab);

/** Why a checkpoint cannot be signed yet: a balance that was not read must never look like lost wealth. */
export function checkpointBlock(x: { ready: boolean; unread: number; connectedUnread: boolean; complete: boolean }): string | null {
  if (!x.ready) return "Your assets are still loading.";
  if (x.unread > 0) return `${x.unread} wallet${x.unread === 1 ? " is" : "s are"} not fully read yet. Wait, or remove the wallet, before you record a checkpoint.`;
  if (x.connectedUnread) return "The balance of the connected wallet is not read yet.";
  if (!x.complete) return "A metal price is missing, so your wealth cannot be worked out now.";
  return null;
}
