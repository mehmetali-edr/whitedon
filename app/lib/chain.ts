// Shared (browser + server) chain helpers. No secrets here.
import { failoverFetch } from "./rpcFailover";
import { AnchorProvider, Program, BN } from "@anchor-lang/core";
import { Connection, PublicKey } from "@solana/web3.js";
import idl from "./idl/whitedon.json";
import cfg from "./chain-config.json";
import { fundTotals } from "./fundAccounting";
import { refundStatus } from "./refundEligibility";

/**
 * The program this app talks to. One source: chain-config.json (the same id as declare_id!, Anchor.toml
 * and the docs), or NEXT_PUBLIC_PROGRAM_ID for a preview that points at a test deployment. The IDL is
 * the generated interface of the code in this branch; its address is replaced by this one at runtime.
 * See docs/PROGRAM-VERSIONS.md for which version runs at which address.
 */
export const PROGRAM_ID = new PublicKey(process.env.NEXT_PUBLIC_PROGRAM_ID || cfg.programId);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const IDL: any = JSON.parse(JSON.stringify(idl).split(idl.address).join(PROGRAM_ID.toBase58()));
/** WhiteDon's own devnet test dollar (tUSD). The first campaigns hold it; the faucet mints it. */
export const MINT = new PublicKey(cfg.mint);
/** Circle's USDC on Solana devnet (developers.circle.com/stablecoins/usdc-contract-addresses). New campaigns hold it. */
export const USDC_MINT = new PublicKey("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");
export const USDC_FAUCET = "https://faucet.circle.com/";
export const isUsdc = (mint?: string | PublicKey | null) => !!mint && mint.toString() === USDC_MINT.toBase58();
/** Short token name for a campaign's mint. */
export const tokenName = (mint?: string | PublicKey | null) => (isUsdc(mint) ? "USDC" : "tUSD");
export const DECIMALS = 6;
export const RPC = process.env.NEXT_PUBLIC_WHITEDON_RPC || cfg.rpc;
export const CHAIN = cfg;

export const explorer = (kind: "tx" | "address", v: string) =>
  `https://explorer.solana.com/${kind}/${v}?cluster=devnet`;

export function campaignPda(id: number) {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("campaign"), new BN(id).toArrayLike(Buffer, "le", 8)],
    PROGRAM_ID
  )[0];
}
export function vaultPda(campaign: PublicKey) {
  return PublicKey.findProgramAddressSync([Buffer.from("vault"), campaign.toBuffer()], PROGRAM_ID)[0];
}
export function donationPda(campaign: PublicKey, index: number) {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("donation"), campaign.toBuffer(), new BN(index).toArrayLike(Buffer, "le", 8)],
    PROGRAM_ID
  )[0];
}
export function invoicePda(campaign: PublicKey, hash: Uint8Array) {
  return PublicKey.findProgramAddressSync([Buffer.from("invoice"), campaign.toBuffer(), Buffer.from(hash)], PROGRAM_ID)[0];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function getProgram(provider: AnchorProvider): any {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return new Program(IDL, provider);
}

/** Reads fall back to the public devnet RPC when the configured one is down (lib/rpcFailover.ts). */
export const rpcFailover = failoverFetch({
  primary: RPC,
  fallback: cfg.rpc,
  publicPrimary: RPC === cfg.rpc,
  log: (m) => console.warn("[rpc]", m),
});

export function connection() {
  return new Connection(RPC, { commitment: "confirmed", fetch: rpcFailover.fetch });
}

/**
 * Waits for a transaction over plain HTTP. `confirmTransaction` opens a
 * websocket subscription, and RPC websockets drop often on devnet, which
 * web3.js reports as "ws error". Polling never opens a socket.
 */
export async function confirmTx(conn: Connection, sig: string, timeoutMs = 60_000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const { value } = await conn.getSignatureStatuses([sig]);
    const s = value[0];
    if (s?.err) throw new Error(`Transaction failed: ${JSON.stringify(s.err)}`);
    if (s && (s.confirmationStatus === "confirmed" || s.confirmationStatus === "finalized")) return;
    await new Promise((r) => setTimeout(r, 800));
  }
  throw new Error("Devnet is slow to confirm. Check the transaction in the explorer in a moment.");
}

export const toUnits = (usd: number) => new BN(Math.round(usd * 10 ** DECIMALS));
export const fromUnits = (v: { toString(): string } | number) => Number(v.toString()) / 10 ** DECIMALS;
export const usd = (n: number, digits = 0) =>
  "$" + n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
/** Early sandbox entries carry a wallet tag ("… Abcd…Wxyz") that was not always their own: leave it out. */
export const cleanName = (s: string) => s.replace(/\s+[1-9A-HJ-NP-Za-km-z]{4}…[1-9A-HJ-NP-Za-km-z]{4}$/, "");
export const short = (k: string) => k.slice(0, 4) + "…" + k.slice(-4);

// ---- shapes the API sends to the browser ----
export type CampaignView = {
  id: number;
  pda: string;
  vault: string;
  /** Token the vault holds: Circle devnet USDC, or the older tUSD test token. */
  mint: string;
  /** The wallet that runs the campaign on chain (posts invoices). */
  authority: string;
  category: number;
  urgent: boolean;
  title: string;
  goal: number;
  raised: number;
  spent: number;
  donationCount: number;
  invoiceCount: number;
  signers: string[];
  threshold: number;
  auditor: string;
  zakatRaised: number;
  /** v8: zakat already paid to asnaf-tagged invoices (the campaign's zakat ledger) */
  zakatSpent?: number;
  /** whether the zakat ledger account was read: "found", "none" (no account: nothing paid from zakat),
   *  "unknown" (the read failed). Absent on older state = unknown when the campaign holds zakat. */
  zakatLedger?: "found" | "none" | "unknown";
  /** v5 settings (close, deadline, auditor timeout, fast path); absent for campaigns without them. */
  ext?: CampaignExtView;
  /** v6 new rules: a desk-verified independent signer must approve every payout, only verified
   *  suppliers can be paid. Absent = legacy rules. */
  rules?: RulesView;
  /** R03: the settlement partner's simulated gifts, kept out of raised / zakatRaised / donationCount (lib/simGifts) */
  sim?: { raised: number; zakat: number; count: number };
};
export type RulesView = { pda: string; independent: string; accepted: boolean; adoptedAt: number };
/** v6 registries kept by the verification desk (a separate key from the AI Auditor). */
type RegBase = { pda: string; wallet: string; verifiedAt: number; active: boolean; sandbox: boolean; registrar: string };
export type IndependentView = RegBase & { name: string; title: string; firm: string; licence: string };
export type SupplierView = RegBase & { legalName: string; vkn: string; city: string };
export type WitnessView = RegBase & { title: string; institution: string; city: string };
/** v8: a recipient's "I received it": only a hash and the asnaf class (1-8) are on chain. */
export type ReceiptView = { pda: string; invoice: string; asnaf: number; byCode: boolean; confirmed: boolean; issuer: string; at: number };
export type DeliveryView = { pda: string; invoice: string; witness: string; photo: string; count: number; condition: "ok" | "partial" | "damaged"; at: number };
export type Registry = { desk: string | null; sandboxDesk: string | null; independents: IndependentView[]; suppliers: SupplierView[]; witnesses: WitnessView[] };
/** "verified" (by the real desk), "sandbox" (test registrar), "pending" (applied), "revoked". */
export function regStatus(e: RegBase): "verified" | "sandbox" | "pending" | "revoked" {
  if (e.active) return e.sandbox ? "sandbox" : "verified";
  return e.verifiedAt ? "revoked" : "pending";
}
const pdaOf = (seed: string, k: PublicKey) => PublicKey.findProgramAddressSync([Buffer.from(seed), k.toBuffer()], PROGRAM_ID)[0];
export const configPda = () => PublicKey.findProgramAddressSync([Buffer.from("config")], PROGRAM_ID)[0];
export const rulesPda = (campaign: PublicKey) => pdaOf("rules", campaign);
export const independentPda = (wallet: PublicKey) => pdaOf("independent", wallet);
export const supplierPda = (wallet: PublicKey) => pdaOf("supplier", wallet);
export const witnessPda = (wallet: PublicKey) => pdaOf("witness", wallet);
export const deliveryPda = (invoice: PublicKey, witness: PublicKey) =>
  PublicKey.findProgramAddressSync([Buffer.from("delivery"), invoice.toBuffer(), witness.toBuffer()], PROGRAM_ID)[0];
/** Accounts every rule check may need; harmless on legacy campaigns (the program only reads them under new rules).
 *  Program v7 also reads the independent signer's entry of campaigns opened before it, to tell test campaigns
 *  (sandbox entries allowed) from real ones; v6 ignores it, so this can ship before the upgrade. */
export const ruleAccounts = (campaign: PublicKey, payee?: PublicKey, independent?: PublicKey | string) =>
  [rulesPda(campaign), ...(payee ? [supplierPda(payee)] : []), ...(independent ? [independentPda(new PublicKey(independent))] : [])]
    .map((pubkey) => ({ pubkey, isSigner: false, isWritable: false }));
/** v8 zakat: the campaign zakat ledger, an invoice asnaf tag, a recipient receipt. */
export const zakatLedgerPda = (campaign: PublicKey) => PublicKey.findProgramAddressSync([Buffer.from("zakat"), campaign.toBuffer()], PROGRAM_ID)[0];
export const asnafTagPda = (invoice: PublicKey) => PublicKey.findProgramAddressSync([Buffer.from("asnaf"), invoice.toBuffer()], PROGRAM_ID)[0];
export const receiptPda = (invoice: PublicKey, proof: Uint8Array) => PublicKey.findProgramAddressSync([Buffer.from("receipt"), invoice.toBuffer(), Buffer.from(proof)], PROGRAM_ID)[0];
/** What a payout carries for the v8 zakat rule: the invoice asnaf tag (read) and the zakat ledger (written).
 *  Harmless where they do not exist, and ignored by programs before v8. */
export const zakatAccounts = (campaign: PublicKey, invoice: PublicKey) => [
  { pubkey: asnafTagPda(invoice), isSigner: false, isWritable: false },
  { pubkey: zakatLedgerPda(campaign), isSigner: false, isWritable: true },
];
/**
 * What is in the vault now (raised - paid out - refunded), split into the zakat and the general
 * gifts the v8/v9 program keeps apart (lib/fundAccounting has the rules). After a close, general
 * gifts go back by formula; unused zakat is held for review (no rule decides it automatically).
 * zakat, general and zakatHeld are null when the zakat ledger could not be read.
 */
export function fundOf(c: Pick<CampaignView, "id" | "raised" | "spent" | "zakatRaised" | "zakatSpent" | "zakatLedger" | "ext">) {
  const t = fundTotals(c);
  return { vault: t.vault, zakat: t.zakat.left, general: t.general.left, refunded: t.refunded, zakatHeld: t.zakatHeld, known: t.ledger === "known", mismatch: t.mismatch };
}

/** v9: when each signer seat changed hands, and who approved an invoice (one record per signer). */
export const signerLogPda = (campaign: PublicKey) => PublicKey.findProgramAddressSync([Buffer.from("signers"), campaign.toBuffer()], PROGRAM_ID)[0];
export const approvalPda = (invoice: PublicKey, signer: PublicKey) => PublicKey.findProgramAddressSync([Buffer.from("approval"), invoice.toBuffer(), signer.toBuffer()], PROGRAM_ID)[0];
/** A payout counts approvals by the CURRENT signer of each seat: it carries the signer log and every signer's approval record. */
export const approvalAccounts = (campaign: PublicKey, invoice: PublicKey, signers: string[]) =>
  [signerLogPda(campaign), ...signers.map((s) => approvalPda(invoice, new PublicKey(s)))].map((pubkey) => ({ pubkey, isSigner: false, isWritable: false }));
/** v9: an approval that names its signer (approve_signed); the signer log rides along. */
export const approveAccounts = (campaign: PublicKey, invoice: PublicKey, signer: PublicKey) => ({
  accounts: { signer, campaign, invoice, approval: approvalPda(invoice, signer) },
  rest: [{ pubkey: signerLogPda(campaign), isSigner: false, isWritable: false }],
});
/** What a delivery confirmation carries, so v7 can see that a sandbox witness acts in a test campaign. */
export const deliveryAccounts = (campaign: PublicKey, independent?: PublicKey | string) =>
  [{ pubkey: campaign, isSigner: false, isWritable: false }, ...ruleAccounts(campaign, undefined, independent)];
/** A checksum-valid tax number from 9 digits (sandbox test suppliers). */
export function vknFrom(nine: string) {
  for (let c = 0; c < 10; c++) if (vknValid(nine + c)) return nine + c;
  throw new Error("bad digits");
}
/** Turkish tax number checksum (mirrors the program). */
export function vknValid(v: string) {
  if (!/^\d{10}$/.test(v)) return false;
  const d = v.split("").map(Number);
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    const t = (d[i] + 9 - i) % 10;
    let x = (t * 2 ** (9 - i)) % 9;
    if (t !== 0 && x === 0) x = 9;
    sum += x;
  }
  return (10 - (sum % 10)) % 10 === d[9];
}
export type CampaignExtView = {
  pda: string;
  closed: boolean;
  closedAt: number;
  /** unix seconds, 0 = none */
  deadline: number;
  auditTimeout: number;
  fastCap: number;
  fastDailyCap: number;
  fastSpentToday: number;
  fastDay: number;
  snapshot: boolean;
  refundPool: number;
  refundBase: number;
  refundCutoff: number;
  refunded: number;
  proposalCount: number;
};
export type ProposalView = { pda: string; campaign: number; nonce: number; kind: "rotate" | "close"; old: string; new: string; approvals: number[]; done: boolean; time: number };
/** 48 hours: the program's default and maximum auditor timeout. */
export const DEFAULT_AUDIT_TIMEOUT = 48 * 3600;
export const ended = (c: CampaignView, now = Date.now() / 1000) => !!c.ext && (c.ext.closed || (c.ext.deadline > 0 && now >= c.ext.deadline));
export const auditTimeout = (c: CampaignView) => c.ext?.auditTimeout ?? DEFAULT_AUDIT_TIMEOUT;
/** Pending, unaudited, and past the campaign's auditor timeout: payable with every signer. */
export const timedOut = (c: CampaignView, inv: InvoiceView, now = Date.now() / 1000) =>
  inv.status === "pending" && !inv.audited && now >= inv.time + auditTimeout(c);
/** What a donor's receipt can take back now, by the program's claim_refund rule (lib/refundEligibility). */
export function refundShare(c: CampaignView, d: DonationView) {
  return refundStatus(c, d).amount ?? 0;
}
export function extPda(campaign: PublicKey) {
  return PublicKey.findProgramAddressSync([Buffer.from("ext"), campaign.toBuffer()], PROGRAM_ID)[0];
}
export function proposalPda(campaign: PublicKey, nonce: number) {
  return PublicKey.findProgramAddressSync([Buffer.from("proposal"), campaign.toBuffer(), new BN(nonce).toArrayLike(Buffer, "le", 8)], PROGRAM_ID)[0];
}
export function refundPda(donation: PublicKey) {
  return PublicKey.findProgramAddressSync([Buffer.from("refund"), donation.toBuffer()], PROGRAM_ID)[0];
}
export function fastPda(invoice: PublicKey) {
  return PublicKey.findProgramAddressSync([Buffer.from("fast"), invoice.toBuffer()], PROGRAM_ID)[0];
}
export type DonationView = { pda: string; campaign: number; donor: string; amount: number; index: number; time: number; kind: "gift" | "zakat" | "faith"; kindId: number; refund?: { amount: number; at: number } };
export type InvoiceView = {
  pda: string;
  campaign: number;
  index: number;
  hash: string;
  payee: string;
  amount: number;
  description: string;
  uri: string;
  status: "pending" | "paid" | "vetoed" | "voided";
  approvals: number[];
  audited: boolean;
  aiScore: number;
  aiHeld: boolean;
  vetoedBy: string | null;
  time: number;
  /** Paid on the disaster fast path by one signer before the audit (v5). */
  fast?: { signer: string; at: number };
  /** Off-chain Auditor explanation, if any. */
  note?: AuditNote;
  /** The charity withdrew it before any signer acted (signed memo). */
  withdrawn?: { at: number; reason: string; tx: string };
  /** v6: delivery confirmations by desk-verified witnesses (on chain). */
  deliveries?: DeliveryView[];
  /** v9: who approved, by their own key (approve_signed records) */
  approvedBy?: { signer: string; at: number }[];
  /** v8: the asnaf class the charity tagged it with (zakat may pay it), and recipients' receipts. */
  asnaf?: number;
  receipts?: ReceiptView[];
};
export type AuditNote = {
  score: number; hold: boolean; verdict: string; reasons: string[]; mode: "claude" | "gemini" | "rules"; at: number; tx?: string;
  /** Whether the AI reader read the invoice file itself: "ai" ran, "busy" tried and fell back, "off" no key. */
  reader?: "ai" | "busy" | "off"; readerSummary?: string;
};
export type BadgeView = { pda: string; owner: string; category: number; claimedAt: number };
export type ChainState = {
  campaigns: CampaignView[];
  donations: DonationView[];
  invoices: InvoiceView[];
  badges: BadgeView[];
  proposals?: ProposalView[];
  /** v6 registries (independent signers, suppliers, delivery witnesses). */
  registry?: Registry;
  /** Campaigns opened by the campaign agent (presentation data, off chain). */
  extra: import("./catalog").CampaignMeta[];
  fetchedAt: number;
  /** R03: gifts signed by the settlement partner (simulation), never in `donations` (lib/simGifts) */
  simDonations?: DonationView[];
};

export function badgePda(owner: PublicKey, category: number) {
  return PublicKey.findProgramAddressSync([Buffer.from("badge"), owner.toBuffer(), Buffer.from([category])], PROGRAM_ID)[0];
}

/** Under the new rules the independent signer must be among the approvals. */
export function independentApproved(c: CampaignView, inv: InvoiceView) {
  if (!c.rules) return true;
  const i = c.signers.indexOf(c.rules.independent);
  return c.rules.accepted && i >= 0 && inv.approvals.includes(i);
}
export function requiredApprovals(c: CampaignView, inv: InvoiceView) {
  return inv.aiHeld || timedOut(c, inv) ? c.signers.length : c.threshold;
}
