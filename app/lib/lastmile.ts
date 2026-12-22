// Last-mile confirmation: the charity makes a hand-off code (and QR) for goods that reach a
// distribution point (a paid invoice or a received in-kind shipment). The recipient or a field
// volunteer scans it and confirms receipt, with their wallet (a signed message) or the one-time
// code. No personal data: only a count, the condition and, for wallets, the address. Each step is a
// hash memo on Solana ("whitedon:handoff:<sha>:<id>", "whitedon:lastmile:<sha>:<id>").
import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { canonical, memoText } from "./memo";
import { anchorAs } from "./memoServer";
import { keys } from "./server";
import { store, update } from "./store";

export type Confirmation = {
  at: number;
  method: "wallet" | "code";
  /** Only for wallet confirmations (a pseudonymous address, never a name). */
  wallet?: string;
  count: number;
  condition: "ok" | "damaged" | "partial";
  sha256: string;
  tx: string | null;
};
export type Handoff = {
  id: string;
  campaign: number;
  refKind: "invoice" | "shipment";
  /** Invoice account, or in-kind shipment code. */
  ref: string;
  label: string;
  /** How many recipients / confirmations this point expects. */
  expected: number;
  codeHash: string;
  createdBy: string;
  createdAt: number;
  sha256: string;
  tx: string | null;
  confirmations: Confirmation[];
};
/** What the browser may see (never the code hash). */
export type HandoffView = Omit<Handoff, "codeHash">;

const KEY = "handoffs";
const hashCode = (id: string, code: string) => createHash("sha256").update(`${id}|${code.trim().toUpperCase()}`).digest("hex");
const sha = (v: unknown) => createHash("sha256").update(canonical(v)).digest("hex");
const view = ({ codeHash: _c, ...h }: Handoff): HandoffView => h; // eslint-disable-line @typescript-eslint/no-unused-vars
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export async function listHandoffs(filter?: { campaign?: number; ref?: string }) {
  const all = (await store.get<Handoff[]>(KEY)) ?? [];
  return all.filter((h) => (filter?.campaign === undefined || h.campaign === filter.campaign) && (!filter?.ref || h.ref === filter.ref)).map(view);
}
export async function getHandoff(id: string) {
  const h = ((await store.get<Handoff[]>(KEY)) ?? []).find((x) => x.id === id);
  return h ? view(h) : null;
}

/** Wallet confirmations sign exactly this text. */
export const confirmText = (h: { id: string; label: string }, count: number, condition: string) =>
  `WhiteDon last mile: I confirm receiving ${count} × ${h.label} (${condition}) at hand-off ${h.id}. This moves no funds.`;

export async function createHandoff(b: { campaign: number; refKind: "invoice" | "shipment"; ref: string; label: string; expected: number; createdBy: string }) {
  const id = "LM-" + randomBytes(4).toString("hex").toUpperCase();
  const code = Array.from(randomBytes(8), (x) => ALPHABET[x % ALPHABET.length]).join("");
  const rec = { id, campaign: b.campaign, refKind: b.refKind, ref: b.ref, label: b.label.slice(0, 80), expected: Math.min(500, Math.max(1, Math.round(b.expected))), createdBy: b.createdBy, createdAt: Date.now() };
  const s = sha(rec);
  const tx = await anchorAs(keys.org, memoText("handoff", s, id)).catch(() => null);
  const h: Handoff = { ...rec, codeHash: hashCode(id, code), sha256: s, tx, confirmations: [] };
  await update<Handoff[]>(KEY, [], (l) => [...l.slice(-999), h]);
  return { handoff: view(h), code };
}

export async function confirmHandoff(b: { id: string; count: number; condition: string; code?: string; wallet?: string; walletOk?: boolean }) {
  const all = (await store.get<Handoff[]>(KEY)) ?? [];
  const h = all.find((x) => x.id === b.id);
  if (!h) throw new Error("Unknown hand-off code.");
  const done = h.confirmations.reduce((a, c) => a + c.count, 0);
  if (done >= h.expected) throw new Error("Everything at this point has already been confirmed.");
  const count = Math.min(h.expected - done, Math.max(1, Math.round(Number(b.count) || 1)));
  const condition = b.condition === "damaged" ? "damaged" : b.condition === "partial" ? "partial" : "ok";
  let method: Confirmation["method"];
  if (b.wallet) {
    if (!b.walletOk) throw new Error("The wallet signature does not match.");
    if (h.confirmations.some((c) => c.wallet === b.wallet)) throw new Error("This wallet already confirmed here.");
    method = "wallet";
  } else {
    if (!b.code || hashCode(h.id, b.code) !== h.codeHash) throw new Error("That code is not right for this hand-off.");
    method = "code";
  }
  const rec = { id: h.id, at: Date.now(), method, wallet: b.wallet, count, condition };
  const s = sha(rec);
  const tx = await anchorAs(keys.org, memoText("lastmile", s, h.id)).catch(() => null);
  const conf: Confirmation = { at: rec.at, method, ...(b.wallet ? { wallet: b.wallet } : {}), count, condition, sha256: s, tx };
  let out: Handoff | undefined;
  await update<Handoff[]>(KEY, [], (l) => l.map((x) => (x.id === h.id ? (out = { ...x, confirmations: [...x.confirmations, conf] }) : x)));
  return { handoff: view(out ?? h), confirmation: conf };
}
