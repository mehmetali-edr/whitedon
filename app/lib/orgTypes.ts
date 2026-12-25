// Organization verification: shared types and the exact records each signature covers.
// A charity applies by signing its application in its own wallet (a memo transaction); WhiteDon's
// verification desk checks the licence off line and signs the approval. Both memos carry the
// sha256 of the record. Until approved, the charity's campaigns take no donations.
import cfg from "./chain-config.json";

/** The verification desk's own key (the on-chain Config admin). It is not the AI Auditor's key and
 *  the server never holds it: the desk signs every approval in its own wallet. */
export const DESK = cfg.desk;
/** The sandbox test registrar (server-held, devnet only): what it verifies is labelled a test entry. */
export const SANDBOX_DESK = cfg.sandboxDesk;

export type OrgRecord = {
  name: string;
  wallet: string;
  licenseNo: string;
  authority: string;
  /** "sample" = a made-up organization of the demo: it can take test gifts, and is never shown as verified. */
  status: "pending" | "verified" | "sample";
  appliedAt: number;
  applyTx: string;
  verifiedAt?: number;
  verifyTx?: string;
  /** "wallet" = signed in the visitor's own wallet; "demo" = signed by the demo charity key. */
  signedWith?: "wallet" | "demo";
};

export const applicationRecord = (o: { name: string; wallet: string; licenseNo: string; authority: string }) =>
  `whitedon-org-application|${o.name}|${o.wallet}|licence:${o.licenseNo}|authority:${o.authority}`;
export const approvalRecord = (o: { name: string; wallet: string; licenseNo: string; applyTx: string }) =>
  `whitedon-org-verified|${o.name}|${o.wallet}|licence:${o.licenseNo}|application:${o.applyTx}`;

/** Its campaigns can take (test) donations: approved by the desk, or one of the demo's sample organizations. */
export const canTakeGifts = (orgs: Record<string, OrgRecord> | null | undefined, name: string) => ["verified", "sample"].includes(orgs?.[name]?.status ?? "");
