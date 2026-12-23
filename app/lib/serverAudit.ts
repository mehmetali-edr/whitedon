// Audit log of everything a server-held key signs. Every transaction the server sends goes through
// sendTx, which records here what was signed, by which key, and the Solana signature. The log is
// public (GET /api/audit-log), so anyone can compare it with the chain.
import "server-only";
import { createHash } from "node:crypto";
import type { Transaction } from "@solana/web3.js";
import idl from "./idl/whitedon.json";
import { CHAIN, PROGRAM_ID } from "./chain";
import { MEMO_PROGRAM } from "./memo";
import { update, store } from "./store";

export type AuditEntry = { at: number; sig: string; keys: string[]; actions: string[] };
const KEY = "server-audit";
const MAX = 400;

const byDisc = new Map<string, string>(
  (idl as { instructions: { name: string; discriminator: number[] }[] }).instructions.map((i) => [Buffer.from(i.discriminator).toString("hex"), i.name])
);
/** Names the public keys the server holds, so the log reads "org (charity demo key)" and not a bare address. */
export function keyName(pub: string, sandboxDesk?: string) {
  if (pub === CHAIN.org) return "org · demo charity key";
  if (pub === CHAIN.auditor) return "auditor · AI Auditor key";
  if (sandboxDesk && pub === sandboxDesk) return "sandbox-desk · sandbox test registrar";
  const s = CHAIN.signers.indexOf(pub);
  if (s >= 0) return `signer-${s} · demo signer key`;
  const p = CHAIN.suppliers.indexOf(pub);
  if (p >= 0) return `supplier-${p} · demo supplier key`;
  return pub;
}

export function describe(tx: Transaction) {
  return tx.instructions.map((ix) => {
    if (ix.programId.equals(PROGRAM_ID)) return "whitedon:" + (byDisc.get(Buffer.from(ix.data.subarray(0, 8)).toString("hex")) ?? "unknown");
    if (ix.programId.equals(MEMO_PROGRAM)) {
      const t = Buffer.from(ix.data).toString("utf8");
      return "memo:" + t.split(":").slice(0, 2).join(":");
    }
    return ix.programId.toBase58() === "11111111111111111111111111111111" ? "system:transfer" : "token/other";
  });
}

export async function logServerTx(tx: Transaction, signers: string[], sig: string, sandboxDesk?: string) {
  const entry: AuditEntry = { at: Math.floor(Date.now() / 1000), sig, keys: signers.map((k) => keyName(k, sandboxDesk)), actions: describe(tx) };
  await update<AuditEntry[]>(KEY, [], (list) => {
    list.unshift(entry);
    list.length = Math.min(list.length, MAX);
  }).catch(() => {});
}

export const readAudit = async () => (await store.get<AuditEntry[]>(KEY)) ?? [];
/** A stable fingerprint of the log so far (handy to quote in a report). */
export const auditDigest = (list: AuditEntry[]) => createHash("sha256").update(list.map((e) => e.sig).join(",")).digest("hex").slice(0, 16);
