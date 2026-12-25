// Invoice files and delivery photos. Only the SHA-256 of the exact file is kept (the file itself
// stays with the charity); the hash is put on Solana:
// - invoice file: it is the invoice account's own `hash` (submit_invoice), so the same file can
//   never be submitted twice to a campaign, and its account address is derived from it
// - delivery photo: a memo transaction "whitedon:delivery:<sha256>:<invoice>" signed by the charity
import "server-only";
import { anchorAs, checkWalletMemo, readMemo } from "./memoServer";
import { memoText } from "./memo";
import { keys } from "./server";
import { store, update } from "./store";

export type Evidence = {
  id: string;
  campaign: number;
  /** Invoice account (PDA) this file belongs to. */
  invoice: string;
  kind: "invoice" | "delivery";
  /** Delivery photos: taken before payment, or after (goods arrived). */
  stage?: "before" | "after";
  name: string;
  mime: string;
  size: number;
  sha256: string;
  /** Transaction that put the hash on chain. */
  anchorTx: string | null;
  signer: string;
  signerLabel?: string;
  /** ms */
  at: number;
  /** Delivery photos: when the photo was taken, from the file's timestamp (ms; a hint, not proof). */
  takenAt?: number;
  withdrawn?: { at: number; reason: string; tx: string };
};

const KEY = "evidence";
export const listEvidence = async () => (await store.get<Evidence[]>(KEY)) ?? [];
export const findByHash = async (sha256: string) => (await listEvidence()).find((e) => e.sha256 === sha256);

export async function saveEvidence(ev: Evidence) {
  await update<Evidence[]>(KEY, [], (l) => {
    if (!l.some((x) => x.sha256 === ev.sha256)) l.push(ev);
  });
  return ev;
}

/** The invoice file was submitted with submit_invoice (hash = file sha256). */
export async function recordInvoiceFile(input: { campaign: number; invoice: string; name: string; mime: string; size: number; sha256: string; tx: string; signer?: string }) {
  return saveEvidence({
    id: input.sha256.slice(0, 16),
    campaign: input.campaign,
    invoice: input.invoice,
    kind: "invoice",
    name: input.name.slice(0, 120),
    mime: input.mime,
    size: input.size,
    sha256: input.sha256,
    anchorTx: input.tx || null,
    signer: input.signer ?? keys.org.publicKey.toBase58(),
    signerLabel: "the charity (campaign authority)",
    at: Date.now(),
  });
}

/** A delivery photo: the charity signs a memo carrying the photo's hash. For the samples that is the server's
 *  test key. For a campaign run from the charity's own wallet (`own`), the first call returns the memo to
 *  sign and the second one, with the signature, checks it on Solana. */
export async function addDeliveryPhoto(input: { campaign: number; invoice: string; stage: "before" | "after"; name: string; mime: string; size: number; sha256: string; takenAt?: number }, own?: { authority: string; sig?: string }): Promise<Evidence | { memo: string }> {
  const dup = await findByHash(input.sha256);
  if (dup) throw new Error("This exact photo is already on record. Take a new one.");
  const memo = memoText("delivery", input.sha256, input.invoice);
  if (own && !own.sig) return { memo };
  if (own) await checkWalletMemo(own.sig, own.authority, memo);
  const tx = own ? own.sig! : await anchorAs(keys.org, memo);
  return saveEvidence({
    id: input.sha256.slice(0, 16),
    ...input,
    name: input.name.slice(0, 120),
    kind: "delivery",
    anchorTx: tx,
    signer: own?.authority ?? keys.org.publicKey.toBase58(),
    signerLabel: "the charity",
    at: Date.now(),
  });
}

/** Public check of a hash: our record, plus what Solana itself says about the anchor. */
export async function verifyHash(sha256: string, invoiceHashes: Map<string, { pda: string; campaign: number; description: string }>) {
  const e = await findByHash(sha256);
  const inv = invoiceHashes.get(sha256);
  let onChain: { memoMatches: boolean; signers: string[]; at: number } | null = null;
  if (e?.anchorTx) {
    const m = await readMemo(e.anchorTx).catch(() => null);
    if (m) onChain = { memoMatches: m.ok && (m.memos.some((x) => x.includes(sha256)) || !!inv), signers: m.signers, at: m.at };
  }
  return { sha256, found: !!(e || inv), evidence: e ?? null, invoice: inv ?? null, onChain };
}
