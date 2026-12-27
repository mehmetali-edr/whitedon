// Zakat for others (wakalah): "Me" plus people the donor pays zakat for (a grandmother, a parent).
// Names live ONLY in this browser. On chain and on the server a person is a hash of a random
// browser-only salt and the person's id, so nothing identifying leaves the browser.
// Each person has their own wallets, assets, debts, nisab and hawl. A wallet can be split: "$5,000
// of this wallet belongs to Grandmother", and the same money is never counted twice.
// Pure helpers (unit-tested) plus the localStorage shape.
export const ME = "me";
export type Person = { id: string; name: string };
export type People = { salt: string; list: Person[]; active: string };
export const PEOPLE_KEY = "whitedon-zakat-people";
export const WAKALAH_NOTE =
  "Giving zakat for someone else is generally accepted when the money is theirs and they agreed; details vary, not a fatwa.";

/** localStorage key of one person's data: "Me" keeps the original keys, so nothing saved is lost. */
export const personKey = (base: string, person: string) => (person === ME ? base : `${base}:${person}`);

export const emptyPeople = (salt: string): People => ({ salt, list: [], active: ME });

/** Add a person by name (trimmed, 1-40 characters, no duplicate names). At most 12. */
export function addPerson(p: People, name: string, id: string): People {
  const n = name.trim().slice(0, 40);
  if (!n || p.list.length >= 12 || p.list.some((x) => x.name.toLowerCase() === n.toLowerCase()) || n.toLowerCase() === "me") return p;
  return { ...p, list: [...p.list, { id, name: n }], active: id };
}
export function removePerson(p: People, id: string): People {
  return { ...p, list: p.list.filter((x) => x.id !== id), active: p.active === id ? ME : p.active };
}
export const personName = (p: People | null, id: string) => (id === ME ? "Me" : p?.list.find((x) => x.id === id)?.name ?? "Someone");

/** The text that is hashed for a person: never the name. */
export const personSeed = (salt: string, id: string) => `whitedon-person|${salt}|${id}`;

/** The hash the server and the chain see for a person; "Me" has none. Browser only. */
export async function personHash(salt: string, id: string): Promise<string | undefined> {
  if (id === ME) return undefined;
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(personSeed(salt, id)));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Shared wallets: what one person owns of a wallet worth `value`.
 * `share` = the amount this person was given of it (they own at most that much);
 * without a share they own what is left after everyone else's shares.
 */
export function ownedValue(value: number, share: number | undefined, sharedAway: number) {
  const v = Math.max(0, value);
  const own = share !== undefined ? Math.min(Math.max(0, share), v) : Math.max(0, v - Math.max(0, sharedAway));
  return Math.round(own * 100) / 100;
}

/** Shares of one wallet add up to more than it holds: the donor must fix them. */
export const overAllocated = (value: number, shares: number[]) => shares.reduce((t, s) => t + Math.max(0, s), 0) > Math.max(0, value) + 0.005;

/** Zakat for one person: 2.5% of net wealth when it reaches nisab, nothing below it. */
export function dueFor(assets: number, debts: number, nisab: number) {
  const net = Math.max(0, assets - Math.max(0, debts));
  const above = nisab > 0 && net >= nisab;
  return { net: Math.round(net * 100) / 100, above, due: above ? Math.floor(net * 0.025 * 100) / 100 : 0 };
}

/**
 * One shared wallet checked for everyone at once. `owners` = each person who lists the wallet, with
 * their fixed part (undefined = "the rest"). A conflict blocks a final zakat summary until fixed:
 * two people both counting "the rest", or parts that add up to more than the wallet holds.
 */
export type SharedOwner = { person: string; share?: number };
export type SharedConflict = { wallet: string; reason: "two-rest" | "over"; people: string[] };
export function sharedConflicts(wallets: { wallet: string; value: number; owners: SharedOwner[] }[]): SharedConflict[] {
  const out: SharedConflict[] = [];
  for (const w of wallets) {
    if (w.owners.length < 2) continue;
    const rest = w.owners.filter((o) => o.share === undefined);
    if (rest.length > 1) out.push({ wallet: w.wallet, reason: "two-rest", people: rest.map((o) => o.person) });
    const fixed = w.owners.filter((o) => o.share !== undefined).map((o) => o.share!);
    if (w.value > 0 && overAllocated(w.value, fixed)) out.push({ wallet: w.wallet, reason: "over", people: w.owners.filter((o) => o.share !== undefined).map((o) => o.person) });
  }
  return out;
}
