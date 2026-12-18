// Invoice details the organiser types in (number, supplier tax number, date, e-invoice ETTN) and
// the AI reader's result, keyed by invoice account. Off chain, like the Auditor's notes; the
// invoice account on Solana carries the file's hash, so these can't be swapped for another file.
import "server-only";
import type { InvoiceMeta } from "./suppliers";
import type { AiReview } from "./aiReader";
import { store, update } from "./store";

export type StoredMeta = InvoiceMeta & { ai?: AiReview; aiStatus?: "ran" | "busy" | "off" };
const KEY = "invoice-meta";

export const listMetas = async () => (await store.get<Record<string, StoredMeta>>(KEY)) ?? {};
export async function saveMeta(pda: string, m: StoredMeta) {
  await update<Record<string, StoredMeta>>(KEY, {}, (all) => void (all[pda] = { ...all[pda], ...m }));
}
