// B4: the bank transfer test, server side. AED only: no vault change, no zakat period change, no bank.
// Each expected transfer is kept under the preview prefix; its reference is unique (set only if new),
// and it can be matched once.
import "server-only";
import { randomBytes } from "node:crypto";
import { store, update } from "../store";
import { WORK_PREFIX, demoTtl } from "../workStore";
import { termsFor } from "./server";
import { matchStatement, parseStatement, synthStatement, transferReference, type Expected, type MatchResult } from "./iban";

const expKey = (ref: string) => WORK_PREFIX + "iban-exp:" + ref;
const QUEUE = WORK_PREFIX + "iban-review";
export type Transfer = Expected & { slug: string; title: string; recipient: string; createdAt: number; owner: string };
export type QueueItem = { at: number; ref: string | null; line: MatchResult["review"][number]["line"]; reason: string };

export async function expectTransfer(slug: unknown, purpose: unknown, amount: unknown, ownerHash: string) {
  const t = termsFor(slug, purpose, amount, "card", "aed_only");
  for (let i = 0; i < 5; i++) {
    const ref = transferReference(randomBytes(8));
    let fresh = false;
    const rec: Transfer = { ref, amountFils: t.amountFils, campaign: t.campaign, purpose: t.purpose, slug: t.slug, title: t.title, recipient: t.recipient, createdAt: Math.floor(Date.now() / 1000), owner: ownerHash };
    // uniqueness: written only when no transfer holds this reference yet
    await update<Transfer | null>(expKey(ref), null, (cur) => { if (cur) return cur; fresh = true; return rec; }, demoTtl(expKey(ref)));
    if (fresh) return rec;
  }
  throw new Error("Could not make a unique reference. Try again.");
}

export const readTransfer = (ref: string) => (/^WD[A-Z0-9]{10}$/.test(ref) ? store.get<Transfer>(expKey(ref)) : Promise.resolve(null));

/** Runs a synthetic statement for one transfer; the one exact line marks it matched, once. */
export async function simulateStatement(ref: string, ownerHash: string) {
  const e = await readTransfer(ref);
  if (!e || e.owner !== ownerHash) throw new Error("No such test transfer in this browser.");
  const now = Math.floor(Date.now() / 1000);
  const csv = synthStatement(e, new Date(now * 1000).toISOString().slice(0, 10), "S" + now.toString(36).toUpperCase());
  const lines = parseStatement(csv);
  let result: MatchResult = { matched: [], review: [] };
  const after = await update<Transfer | null>(expKey(ref), null, (cur) => {
    if (!cur) return cur;
    result = matchStatement(lines, [cur]);
    return result.matched.length ? { ...cur, matched: result.matched[0].line.id } : cur;
  }, demoTtl(expKey(ref)));
  const items: QueueItem[] = result.review.map((r) => ({ at: now, ref, line: r.line, reason: r.reason }));
  await update<QueueItem[]>(QUEUE, [], (q) => [...items, ...q].slice(0, 50), demoTtl(QUEUE));
  return { transfer: after, csv, matched: result.matched, review: result.review };
}
