// Private tracking links: storage. Records live under the work's own key prefix (lib/workStore).
import "server-only";
import { store, update } from "./store";
import { WORK_PREFIX } from "./workStore";
import { checkShare, newToken, shareDays, tokenHash, validToken, type ShareCheck, type ShareRecord } from "./shareLinks";

const recKey = (hash: string) => WORK_PREFIX + "share:" + hash;
const listKey = (donor: string) => WORK_PREFIX + "shares:" + donor;
/** id is the token's SHA-256: it identifies the link to its giver but cannot be turned back into it. */
export type ShareListItem = { id: string; receipt: string; createdAt: number; expiresAt: number; revoked?: number };

export async function createShare(receipt: string, donor: string, days: unknown, nowSec = Math.floor(Date.now() / 1000)) {
  const token = newToken();
  const id = tokenHash(token);
  const rec: ShareRecord = { receipt, donor, createdAt: nowSec, expiresAt: nowSec + shareDays(days) * 86400 };
  await store.set(recKey(id), rec);
  await update<ShareListItem[]>(listKey(donor), [], (l) => { l.push({ id, receipt, createdAt: rec.createdAt, expiresAt: rec.expiresAt }); });
  return { token, id, expiresAt: rec.expiresAt };
}

export async function readShare(token: unknown, receipt: string, nowSec = Math.floor(Date.now() / 1000)): Promise<ShareCheck> {
  if (!validToken(token)) return { ok: false, reason: "unknown" };
  return checkShare(await store.get<ShareRecord>(recKey(tokenHash(token))), receipt, nowSec);
}

export const listShares = async (donor: string) => (await store.get<ShareListItem[]>(listKey(donor))) ?? [];

/** Revokes one of the giver's own links. */
export async function revokeShare(donor: string, id: string, nowSec = Math.floor(Date.now() / 1000)) {
  if (!(await listShares(donor)).some((x) => x.id === id)) throw new Error("No such link.");
  await update<ShareRecord | null>(recKey(id), null, (r) => (r && r.donor === donor ? { ...r, revoked: nowSec } : r));
  await update<ShareListItem[]>(listKey(donor), [], (all) => all.map((x) => (x.id === id ? { ...x, revoked: nowSec } : x)));
}
