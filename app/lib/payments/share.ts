// B3: receipt share links, kept apart from payment links. Pure; the server keeps the tokens.
// - A payment link (/pay-card?campaign=…) asks someone to pay. A share link (/pay-card/s/<token>)
//   shows one finished payment, without its private tracking id or owner controls.
// - Share links are made by the owner, one at a time, and can be revoked.
// - Message previews (the title and text a chat app shows) name the campaign and amount only when the
//   owner agreed to it; otherwise they are generic.
import { randomBytes } from "node:crypto";

export const shareToken = () => randomBytes(9).toString("base64url");
export const validToken = (t: string) => /^[A-Za-z0-9_-]{12}$/.test(t);
export type Share = { token: string; payment: string; previewConsent: boolean; createdAt: number };

/** A short public reference for a record: the receipt number's last part, e.g. "4F2A-9C01". */
export const publicRef = (receiptNo: string | undefined) => {
  const m = /([0-9A-F]{8})$/.exec(receiptNo ?? "");
  return m ? m[1].slice(0, 4) + "-" + m[1].slice(4) : null;
};

export function previewText(p: { title: string; amount: string; purpose: string }, consent: boolean) {
  return consent
    ? { title: `${p.purpose === "zakat" ? "Zakat" : "Sadaqah"} for “${p.title}”`, description: `A ${p.amount} test payment and each step with its evidence, on WhiteDon.` }
    : { title: "A test payment record on WhiteDon", description: "Open the link to see the payment and each step with its evidence." };
}

/** What a shared receipt says about the vault, from the settlement's own state: never "sent" before Solana shows it. */
export function vaultLine(mode: string | undefined, state: string | null | undefined): string {
  if ((mode ?? "aed_only") !== "settlement_sim") return "Kept in dirhams: not a Solana donation.";
  if (state === "verified") return "In the campaign vault: the WhiteDon settlement partner (test) sent it with test tokens, checked on Solana.";
  if (state === "needs_review") return "Chosen for the campaign vault, and kept for review: not confirmed there.";
  return "Chosen for the campaign vault with test tokens: it has not been confirmed there yet.";
}

export const payLink = (origin: string, slug: string) => `${origin}/pay-card?campaign=${encodeURIComponent(slug)}`;
export const shareLink = (origin: string, token: string) => `${origin}/pay-card/s/${token}`;
