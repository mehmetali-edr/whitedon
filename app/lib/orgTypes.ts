// Organization verification: shared types and the exact records each signature covers.
// A charity applies by signing its application in its own wallet (a memo transaction); WhiteDon's
// verification desk checks the licence off line and signs the approval. Both memos carry the
// sha256 of the record. Until approved, the charity's campaigns take no donations.
import cfg from "./chain-config.json";

/** On devnet the desk key is held by the server (like the signer keys), so anyone can try the role. */
export const DESK = cfg.auditor;

export type OrgRecord = {
  name: string;
  wallet: string;
  licenseNo: string;
  authority: string;
  status: "pending" | "verified";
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

export const isVerified = (orgs: Record<string, OrgRecord> | null | undefined, name: string) => orgs?.[name]?.status === "verified";
