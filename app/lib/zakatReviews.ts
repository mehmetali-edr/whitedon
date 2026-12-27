// Eligibility reviews and disputes that a charity's staff record for their own zakat campaigns.
// Off chain, in the shared store; every record names the wallet that wrote it.
import "server-only";
import { randomUUID } from "node:crypto";
import { store, update } from "./store";
import type { Dispute, Review } from "./zakatReport";

const KEY = "zakat-reviews-v1";
type Book = { reviews: Review[]; disputes: Dispute[] };
const EMPTY: Book = { reviews: [], disputes: [] };

export const readBook = async (): Promise<Book> => ({ ...EMPTY, ...((await store.get<Book>(KEY)) ?? {}) });

export async function addReview(by: string, r: Omit<Review, "id" | "at" | "by">) {
  const rec: Review = { ...r, id: randomUUID(), at: Math.floor(Date.now() / 1000), by };
  await update<Book>(KEY, structuredClone(EMPTY), (b) => { b.reviews = [...(b.reviews ?? []), rec]; });
  return rec;
}
export async function addDispute(by: string, d: Omit<Dispute, "id" | "at" | "by" | "resolved">) {
  const rec: Dispute = { ...d, id: randomUUID(), at: Math.floor(Date.now() / 1000), by, resolved: null };
  await update<Book>(KEY, structuredClone(EMPTY), (b) => { b.disputes = [...(b.disputes ?? []), rec]; });
  return rec;
}
export async function resolveDispute(campaign: number, id: string, note: string) {
  let found = false;
  await update<Book>(KEY, structuredClone(EMPTY), (b) => {
    const d = b.disputes.find((x) => x.id === id && x.campaign === campaign && !x.resolved);
    if (d) { d.resolved = { at: Math.floor(Date.now() / 1000), note }; found = true; }
  });
  if (!found) throw new Error("No open dispute with that id on this campaign.");
}
