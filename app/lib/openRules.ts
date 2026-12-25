// What a verified organization may open, checked the same way in the browser (for early messages) and
// on the server (which decides). Pure: no network, no keys.
import { PublicKey } from "@solana/web3.js";
import type { Registry } from "./chain";

/** Campaigns opened by an organization's own wallet: random ids in their own range (sandbox runs use 1e9 to 2e9, the samples start at 3e9). */
export const CHARITY_MIN_ID = 2_000_000_000, CHARITY_MAX_ID = 3_000_000_000;
export const isCharityId = (id: number) => id >= CHARITY_MIN_ID && id < CHARITY_MAX_ID;
export const SIGNER_COUNT = 3, THRESHOLD = 2, MAX_GOAL = 10_000_000;

export type OpenDraft = { title: string; category: number; urgent: boolean; goalUsd: number; location: string; blurb: string };

export function walletAddress(a: unknown): a is string {
  try {
    return typeof a === "string" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a) && PublicKey.isOnCurve(new PublicKey(a).toBytes());
  } catch {
    return false;
  }
}

/** The first thing wrong with the three signers, as a sentence; null when they are fine. */
export function signerProblem(signers: unknown, independent: unknown, authority: string, reg: Registry | undefined): string | null {
  if (!Array.isArray(signers) || signers.length !== SIGNER_COUNT) return "Choose three signers.";
  for (let i = 0; i < signers.length; i++) if (!walletAddress(signers[i])) return `Signer ${i + 1} is not a valid Solana wallet address.`;
  if (new Set(signers).size !== signers.length) return "Each signer needs a different wallet.";
  if (signers.includes(authority)) return "The organization's own wallet cannot be one of the signers.";
  if (typeof independent !== "string" || !signers.includes(independent)) return "One of the three must be the independent signer.";
  const e = reg?.independents.find((x) => x.wallet === independent);
  if (!e) return "The independent signer is not in the registry. They apply there with their own wallet first.";
  if (!e.active) return "The independent signer is not verified in the registry.";
  return null;
}

export function draftProblem(d: Partial<OpenDraft> | null | undefined): string | null {
  if (!d || typeof d.title !== "string" || d.title.trim().length < 5) return "Give the campaign a title.";
  if (new TextEncoder().encode(d.title.trim()).length > 64) return "The title is too long for Solana (64 bytes). Shorten it.";
  if (!Number.isInteger(d.category) || d.category! < 0 || d.category! > 5) return "Choose a cause.";
  if (typeof d.goalUsd !== "number" || !(d.goalUsd >= 1) || d.goalUsd > MAX_GOAL) return "Set a goal between $1 and $10,000,000.";
  if (typeof d.blurb !== "string" || d.blurb.trim().length < 10) return "Write a sentence or two for donors.";
  if (typeof d.location !== "string" || !d.location.trim()) return "Say where the help goes.";
  return null;
}
