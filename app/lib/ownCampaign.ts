// Campaigns run from the charity's own wallet (not the samples' test key on the server): who may be
// paid, how an invoice line is written, and what the signer seats are called. Checked the same way in
// the browser (for early messages) and on the server; the program has the last word. Pure: no network.
import { CHAIN, type CampaignView, type Registry } from "./chain";
import { SIGNER_ROLES } from "./catalog";
import { walletAddress } from "./openRules";

type C = Pick<CampaignView, "authority" | "signers" | "rules">;
/** True when only the charity's own wallet can sign for this campaign; false for the samples the server plays. */
export const ownRun = (c: Pick<CampaignView, "authority">) => c.authority !== CHAIN.org;

/** A campaign whose independent signer came from the sandbox registrar: sandbox suppliers and witnesses count here only. */
export const isTestCampaign = (c: C, reg: Registry | undefined) => !!c.rules && !!reg?.independents.find((i) => i.wallet === c.rules!.independent)?.sandbox;

/** Why this wallet cannot be paid by this campaign, as a sentence; null when it can. */
export function payeeProblem(payee: unknown, c: C, reg: Registry | undefined): string | null {
  if (!walletAddress(payee)) return "Choose a supplier from the registry.";
  if (payee === c.authority || c.signers.includes(payee)) return "The charity or a signer can never be paid.";
  const s = reg?.suppliers.find((x) => x.wallet === payee);
  if (!s) return "This supplier is not in the registry. They apply there with their own wallet first.";
  if (!s.active) return "This supplier is not verified in the registry, or was revoked.";
  if (s.sandbox && !isTestCampaign(c, reg)) return "This supplier is a sandbox test entry, so it cannot be paid by a real campaign.";
  return null;
}
export const payableSuppliers = (c: C, reg: Registry | undefined) => (reg?.suppliers ?? []).filter((s) => !payeeProblem(s.wallet, c, reg));

export type Line = { qty: number; item: string; unit: number };
/** The invoice line as it is written on chain, or what is wrong with it. */
export function invoiceLine(b: { qty?: unknown; item?: unknown; unit?: unknown }): { error: string } | { description: string; total: number; line: Line } {
  const qty = Number(b.qty), unit = Math.round(Number(b.unit) * 100) / 100;
  const item = String(b.item ?? "").replace(/[\s@]+/g, " ").trim();
  if (!item) return { error: "Say what was bought." };
  if (!Number.isInteger(qty) || qty < 1 || qty > 1_000_000) return { error: "The quantity must be a whole number, 1 or more." };
  if (!(unit >= 0.01) || unit > 1_000_000) return { error: "Enter a unit price of at least $0.01." };
  const description = `${qty} × ${item} @ $${unit}`;
  if (new TextEncoder().encode(description).length > 96) return { error: "The item name is too long for Solana. Shorten it." };
  return { description, total: Math.round(qty * unit * 100) / 100, line: { qty, item, unit } };
}

/** What a signer seat is called: the samples have named test roles, a charity's own signers do not. */
export const seatLabel = (c: C, i: number) => (!ownRun(c) ? SIGNER_ROLES[i] : c.rules?.independent === c.signers[i] ? "Independent signer" : undefined) ?? `Signer ${i + 1}`;

export const NOT_WIRED = "This campaign is run from the charity's own wallet. Purchase orders and hand-off codes are signed by WhiteDon's test key, so they work for the sample campaigns only.";
export const MAX_INVOICE_FILE = 4 * 1024 * 1024;
export const INVOICE_MIME = /^(application\/pdf|image\/(jpeg|png|webp|heic))$/;
