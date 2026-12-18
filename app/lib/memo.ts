// Solana Memo program helpers, shared by the browser and the server.
// A proof on WhiteDon is a transaction whose memo is "whitedon:<kind>:<sha256>[:<ref>]",
// signed by the wallet that vouches for the record (the charity, the review desk, a supplier).
import { PublicKey, TransactionInstruction } from "@solana/web3.js";

export const MEMO_PROGRAM = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");

export const memoText = (kind: string, sha256: string, ref?: string | number) => `whitedon:${kind}:${sha256}${ref !== undefined && ref !== "" ? ":" + ref : ""}`;

export function memoIx(signer: PublicKey, text: string) {
  return new TransactionInstruction({
    programId: MEMO_PROGRAM,
    keys: [{ pubkey: signer, isSigner: true, isWritable: false }],
    data: Buffer.from(text, "utf8"),
  });
}

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

/** SHA-256 of bytes or text (Web Crypto: works in the browser and in Node 20+). */
export async function sha256Hex(data: ArrayBuffer | Uint8Array | string) {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data instanceof Uint8Array ? data : new Uint8Array(data);
  return hex(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
}

export const sha256File = async (f: Blob) => sha256Hex(await f.arrayBuffer());

/** Stable JSON (sorted keys) so a record always hashes the same way. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  if (v && typeof v === "object")
    return "{" + Object.keys(v).sort().filter((k) => (v as Record<string, unknown>)[k] !== undefined).map((k) => JSON.stringify(k) + ":" + canonical((v as Record<string, unknown>)[k])).join(",") + "}";
  return JSON.stringify(v);
}
