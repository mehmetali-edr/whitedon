// Server-only helpers: demo keys, cached chain reads, signed actions.
// Keys live in ../.keys (gitignored). They are devnet demo keys only.
import "server-only";
import { store, update } from "./store";
import { charityMetas, refreshCharityMetas } from "./charityStore";
import { isCharityId } from "./openRules";
import { logServerTx } from "./serverAudit";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { Keypair, PublicKey, Transaction } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync, createAssociatedTokenAccountIdempotentInstruction } from "@solana/spl-token";
import {
  CHAIN,
  connection,
  confirmTx,
  getProgram,
  fromUnits,
  vaultPda,
  extPda,
  configPda,
  ruleAccounts,
  zakatAccounts,
  approvalAccounts,
  type RulesView,
  type Registry,
  type DeliveryView,
  type ReceiptView,
  type AuditNote,
  type CampaignExtView,
  type ProposalView,
  type BadgeView,
  type CampaignView,
  type ChainState,
  type DonationView,
  type InvoiceView,
  rpcFailover,
} from "./chain";
import { registerCampaigns, registerTitles, type CampaignMeta } from "./catalog";
import { after } from "next/server";
import seedCampaigns from "./seed-data/campaigns.json";
import seedNotes from "./seed-data/notes.json";

const KEYS_DIR = path.resolve(process.cwd(), "..", ".keys");
// On Vercel the app folder is read-only: keep runtime notes in /tmp and start
// from the snapshot committed in lib/seed-data (public, no secrets).
const DATA_DIR = process.env.VERCEL ? "/tmp/whitedon-data" : path.resolve(process.cwd(), ".data");

// Demo keys: from the WHITEDON_KEYS env var (JSON {name: secretKeyArray})
// when hosted, otherwise from ../.keys on the dev machine. Devnet only.
// WHITEDON_EXTRA_KEYS (same shape) adds keys, e.g. the supplier keys, without editing WHITEDON_KEYS.
let envKeys: Record<string, number[]> | null | undefined;
export function loadKey(name: string): Keypair {
  if (envKeys === undefined)
    envKeys = process.env.WHITEDON_KEYS
      ? { ...JSON.parse(process.env.WHITEDON_KEYS), ...(process.env.WHITEDON_EXTRA_KEYS ? JSON.parse(process.env.WHITEDON_EXTRA_KEYS) : {}) }
      : null;
  const secret = envKeys ? envKeys[name] : JSON.parse(fs.readFileSync(path.join(KEYS_DIR, name + ".json"), "utf8"));
  if (!secret) throw new Error(`Missing demo key "${name}"`);
  return Keypair.fromSecretKey(Uint8Array.from(secret));
}
export const keys = {
  get org() { return loadKey("org"); },
  get auditor() { return loadKey("auditor"); },
  signer(i: number) { return loadKey("signer-" + i); },
  /** The sandbox test registrar: derived from the org key, so it needs no extra secret. Entries it
   *  verifies are marked "sandbox" on chain. The real verification desk key is never on the server. */
  get sandboxDesk() {
    return Keypair.fromSeed(createHash("sha256").update("whitedon-sandbox-desk|").update(Buffer.from(loadKey("org").secretKey)).digest());
  },
};

export const conn = connection();
export function programAs(kp: Keypair) {
  return getProgram(new AnchorProvider(conn, new Wallet(kp), { commitment: "confirmed" }));
}
const reader = () => programAs(Keypair.generate());

// ---------------------------------------------------------------- notes
type Notes = { audits: Record<string, AuditNote> };
const NOTES_FILE = path.join(DATA_DIR, "notes.json");
// The audit reasons live in the shared store (Upstash on the hosted demo), so they survive a
// redeploy and are the same on every server. The old notes file and the seed are read under them.
const NOTES_KEY = "audit-notes-v1";
function fileNotes(): Notes {
  try {
    return JSON.parse(fs.readFileSync(NOTES_FILE, "utf8"));
  } catch {
    return structuredClone(seedNotes) as Notes;
  }
}
export async function readNotes(): Promise<Notes> {
  const saved = await store.get<Notes>(NOTES_KEY).catch(() => null);
  return { audits: { ...fileNotes().audits, ...(saved?.audits ?? {}) } };
}
export async function saveAuditNote(invoicePda: string, note: AuditNote) {
  await update<Notes>(NOTES_KEY, { audits: {} }, (n) => {
    n.audits[invoicePda] = note;
  });
}

// ---------------------------------------------------------------- reads
let cache: { at: number; state: ChainState } | null = null;
let inflight: Promise<ChainState> | null = null;

export function invalidate() {
  cache = null;
}

/** Runs `p` after the response inside a request (Next `after`); outside one (scripts) it just runs. */
function keepAlive(p: Promise<void>) {
  try {
    after(() => p);
  } catch (e) {
    // `after` throws only when called outside a request scope; the promise is already running
    if (!(e instanceof Error) || !/outside a request scope|after\(\)/i.test(e.message)) throw e;
  }
}

export async function getState(maxAgeMs = 5000): Promise<ChainState> {
  // on the public fallback RPC, read less often: its rate limit is shared
  const slow = rpcFailover.recentlyDown(10 * 60_000);
  if (slow) maxAgeMs = Math.max(maxAgeMs, 30_000);
  if (cache && Date.now() - cache.at < maxAgeMs) return withNotes(cache.state);
  if (!inflight) {
    inflight = Promise.all([fetchState(), refreshCharityMetas()])
      .then(([s]) => {
        cache = { at: Date.now(), state: s };
        return s;
      })
      .finally(() => (inflight = null));
  }
  // a full read from the public RPC takes a while: show the last snapshot and refresh behind it
  if (slow && cache) {
    const refresh = inflight.then(
      () => undefined,
      (e: Error) => console.warn("[rpc] background refresh failed:", e.message),
    );
    // on serverless the instance may freeze once the response is sent: keep it alive for the refresh
    keepAlive(refresh);
    return withNotes(cache.state);
  }
  try {
    return await withNotes(await inflight);
  } catch (e) {
    if (cache) return await withNotes(cache.state); // serve stale on RPC hiccups
    throw e;
  }
}

async function withNotes(s: ChainState): Promise<ChainState> {
  const notes = (await readNotes()).audits;
  const extra = loadRegistry();
  return { ...s, extra, invoices: s.invoices.map((i) => (notes[i.pda] ? { ...i, note: notes[i.pda] } : i)) };
}

// ---------------------------------------------------------------- agent campaigns
const REGISTRY = path.join(DATA_DIR, "campaigns.json");
export function loadRegistry(): CampaignMeta[] {
  let list: CampaignMeta[] = seedCampaigns as CampaignMeta[];
  try {
    list = JSON.parse(fs.readFileSync(REGISTRY, "utf8"));
  } catch {}
  // plus the campaigns organizations opened from their own wallets (kept in the shared store)
  list = [...list.filter((m) => !isCharityId(m.id)), ...charityMetas()];
  registerCampaigns(list);
  return list;
}
export function saveRegistry(all: CampaignMeta[]) {
  const list = all.filter((m) => !isCharityId(m.id));
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(REGISTRY, JSON.stringify(list, null, 2));
  loadRegistry();
  invalidate();
}

/* eslint-disable @typescript-eslint/no-explicit-any */
const n0 = (x: { toNumber(): number }) => x.toNumber();
async function fetchState(): Promise<ChainState> {
  const p = reader();
  // All account types belong to this program. Partition one confirmed snapshot
  // locally instead of bursting through the RPC's getProgramAccounts quota.
  const raw = await conn.getProgramAccounts(p.programId);
  const all = (name: string) => {
    const prefix: Buffer = p.coder.accounts.accountDiscriminator(name);
    return raw.flatMap(({ pubkey, account }) => {
      if (!account.data.subarray(0, prefix.length).equals(prefix)) return [];
      // Donation receipts from before v2 are one byte shorter (no kind).
      const data = name === "donation" ? Buffer.concat([account.data, Buffer.alloc(1)]) : account.data;
      try {
        return [{ publicKey: pubkey, account: p.coder.accounts.decode(name, data) }];
      } catch (e) {
        if (name === "donation") return [];
        throw e;
      }
    });
  };
  const [cs, ds, is, bs, es, fs, rs, ps, ru, ind, sup, wit, del] = [
    "campaign", "donation", "invoice", "badge", "campaignExt", "fastPayment",
    "refund", "proposal", "rules", "independent", "supplier", "witness", "delivery",
  ].map(all);
  const config = configPda();
  // as before the single read: an unreadable config or optional (v8) account type is left out, not fatal
  const tolerant = <T,>(f: () => T, none: T): T => { try { return f(); } catch (e) { console.warn("[state] left out:", (e as Error).message); return none; } };
  const cfg = tolerant(() => all("config").find((row) => row.publicKey.equals(config))?.account ?? null, null);
  const optional = (name: string) => p.account[name] ? tolerant(() => all(name), []) : [];
  const tags = optional("asnafTag"), recs = optional("receipt"), apps = optional("approval");
  let ledgers0;
  // a ledger read that fails is "unknown" (null), never an empty list
  try { ledgers0 = p.account.zakatLedger ? all("zakatLedger") : []; } catch { ledgers0 = null; }
  // a failed ledger read is "unknown", never "nothing spent from zakat" (lib/fundAccounting)
  const ledgersRead = ledgers0 !== null;
  const ledgers = ledgers0 ?? [];
  const zakatSpentBy = new Map<string, number>(ledgers.map(({ account: l }: any) => [l.campaign.toBase58(), fromUnits(l.zakatSpent)]));
  const approvedBy = new Map<string, { signer: string; at: number }[]>();
  for (const { account: a } of apps as any[]) approvedBy.set(a.invoice.toBase58(), [...(approvedBy.get(a.invoice.toBase58()) ?? []), { signer: a.signer.toBase58(), at: n0(a.at) }]);
  const asnafBy = new Map<string, number>(tags.map(({ account: t }: any) => [t.invoice.toBase58(), t.asnaf]));
  const receiptsBy = new Map<string, ReceiptView[]>();
  for (const { publicKey, account: r } of recs as any[]) {
    const v: ReceiptView = { pda: publicKey.toBase58(), invoice: r.invoice.toBase58(), asnaf: r.asnaf, byCode: r.byCode, confirmed: r.confirmed, issuer: r.issuer.toBase58(), at: n0(r.at) };
    receiptsBy.set(v.invoice, [...(receiptsBy.get(v.invoice) ?? []), v]);
  }
  const n = (x: { toNumber(): number }) => x.toNumber();
  const extBy = new Map<string, CampaignExtView>(es.map(({ publicKey, account: e }: any) => [e.campaign.toBase58(), {
    pda: publicKey.toBase58(), closed: e.closed, closedAt: n(e.closedAt), deadline: n(e.deadline), auditTimeout: n(e.auditTimeout),
    fastCap: fromUnits(e.fastCap), fastDailyCap: fromUnits(e.fastDailyCap), fastSpentToday: fromUnits(e.fastSpentToday), fastDay: n(e.fastDay),
    snapshot: e.snapshot, refundPool: fromUnits(e.refundPool), refundBase: fromUnits(e.refundBase), refundCutoff: n(e.refundCutoff),
    refunded: fromUnits(e.refunded), proposalCount: n(e.proposalCount),
  }]));
  const fastBy = new Map<string, { signer: string; at: number }>(fs.map(({ account: f }: any) => [f.invoice.toBase58(), { signer: f.signer.toBase58(), at: n(f.at) }]));
  const refundBy = new Map<string, { amount: number; at: number }>(rs.map(({ account: r }: any) => [r.donation.toBase58(), { amount: fromUnits(r.amount), at: n(r.at) }]));
  const rulesBy = new Map<string, RulesView>(ru.map(({ publicKey, account: r }: any) => [r.campaign.toBase58(), { pda: publicKey.toBase58(), independent: r.independent.toBase58(), accepted: r.accepted, adoptedAt: n(r.adoptedAt) }]));
  const base = (publicKey: PublicKey, a: any) => ({ pda: publicKey.toBase58(), wallet: a.wallet.toBase58(), verifiedAt: n(a.verifiedAt), active: a.active, sandbox: a.sandbox, registrar: a.registrar.toBase58() });
  const registry: Registry = {
    desk: cfg ? (cfg as any).admin.toBase58() : null,
    sandboxDesk: cfg ? (cfg as any).sandboxAdmin.toBase58() : null,
    independents: ind.map(({ publicKey, account: a }: any) => ({ ...base(publicKey, a), name: a.name, title: a.title, firm: a.firm, licence: a.licence })),
    suppliers: sup.map(({ publicKey, account: a }: any) => ({ ...base(publicKey, a), legalName: a.legalName, vkn: Buffer.from(a.vkn).toString(), city: a.city })),
    witnesses: wit.map(({ publicKey, account: a }: any) => ({ ...base(publicKey, a), title: a.title, institution: a.institution, city: a.city })),
  };
  const deliveriesBy = new Map<string, DeliveryView[]>();
  for (const { publicKey, account: d } of del as any[]) {
    const v: DeliveryView = { pda: publicKey.toBase58(), invoice: d.invoice.toBase58(), witness: d.witness.toBase58(), photo: Buffer.from(d.photo).toString("hex"), count: d.count, condition: d.condition === 2 ? "damaged" : d.condition === 1 ? "partial" : "ok", at: n(d.at) };
    deliveriesBy.set(v.invoice, [...(deliveriesBy.get(v.invoice) ?? []), v]);
  }
  const badges: BadgeView[] = bs.map(({ publicKey, account: a }: any) => ({
    pda: publicKey.toBase58(),
    owner: a.owner.toBase58(),
    category: a.category,
    claimedAt: a.claimedAt.toNumber(),
  }));
  const idByPda = new Map<string, number>();
  const campaigns: CampaignView[] = cs.map(({ publicKey, account: a }: any) => {
    idByPda.set(publicKey.toBase58(), a.id.toNumber());
    return {
      id: a.id.toNumber(),
      pda: publicKey.toBase58(),
      vault: a.vault.toBase58(),
      mint: a.mint.toBase58(),
      authority: a.authority.toBase58(),
      category: a.category,
      urgent: a.urgent,
      title: a.title,
      goal: fromUnits(a.goal),
      raised: fromUnits(a.raised),
      spent: fromUnits(a.spent),
      donationCount: a.donationCount.toNumber(),
      invoiceCount: a.invoiceCount.toNumber(),
      signers: a.signers.map((s: PublicKey) => s.toBase58()),
      threshold: a.threshold,
      auditor: a.auditor.toBase58(),
      zakatRaised: a.zakatRaised ? fromUnits(a.zakatRaised) : 0,
      ...(zakatSpentBy.has(publicKey.toBase58()) ? { zakatSpent: zakatSpentBy.get(publicKey.toBase58()) } : {}),
      zakatLedger: zakatSpentBy.has(publicKey.toBase58()) ? "found" as const : ledgersRead ? "none" as const : "unknown" as const,
      ...(extBy.has(publicKey.toBase58()) ? { ext: extBy.get(publicKey.toBase58()) } : {}),
      ...(rulesBy.has(publicKey.toBase58()) ? { rules: rulesBy.get(publicKey.toBase58()) } : {}),
    };
  });
  const donations: DonationView[] = ds
    .map(({ publicKey, account: a }: any) => ({
      pda: publicKey.toBase58(),
      campaign: idByPda.get(a.campaign.toBase58()) ?? 0,
      donor: a.donor.toBase58(),
      amount: fromUnits(a.amount),
      index: a.index.toNumber(),
      time: a.createdAt.toNumber(),
      kind: a.kind === 1 ? ("zakat" as const) : a.kind > 1 ? ("faith" as const) : ("gift" as const),
      kindId: a.kind ?? 0,
      ...(refundBy.has(publicKey.toBase58()) ? { refund: refundBy.get(publicKey.toBase58()) } : {}),
    }))
    .sort((x: DonationView, y: DonationView) => y.time - x.time);
  const invoices: InvoiceView[] = is
    .map(({ publicKey, account: a }: any) => {
      const bits: number[] = [];
      for (let i = 0; i < 8; i++) if (a.approvals & (1 << i)) bits.push(i);
      return {
        pda: publicKey.toBase58(),
        campaign: idByPda.get(a.campaign.toBase58()) ?? 0,
        index: a.index.toNumber(),
        hash: Buffer.from(a.hash).toString("hex"),
        payee: a.payee.toBase58(),
        amount: fromUnits(a.amount),
        description: a.description,
        uri: a.uri,
        status: Object.keys(a.status)[0] as InvoiceView["status"],
        approvals: bits,
        audited: a.audited,
        aiScore: a.aiScore,
        aiHeld: a.aiHeld,
        vetoedBy: a.vetoedBy ? a.vetoedBy.toBase58() : null,
        time: a.createdAt.toNumber(),
        ...(fastBy.has(publicKey.toBase58()) ? { fast: fastBy.get(publicKey.toBase58()) } : {}),
        ...(deliveriesBy.has(publicKey.toBase58()) ? { deliveries: deliveriesBy.get(publicKey.toBase58()) } : {}),
        ...(asnafBy.has(publicKey.toBase58()) ? { asnaf: asnafBy.get(publicKey.toBase58()) } : {}),
        ...(receiptsBy.has(publicKey.toBase58()) ? { receipts: receiptsBy.get(publicKey.toBase58()) } : {}),
        ...(approvedBy.has(publicKey.toBase58()) ? { approvedBy: approvedBy.get(publicKey.toBase58()) } : {}),
      };
    })
    .sort((x: InvoiceView, y: InvoiceView) => y.time - x.time);
  const proposals: ProposalView[] = ps.map(({ publicKey, account: a }: any) => {
    const bits: number[] = [];
    for (let i = 0; i < 8; i++) if (a.approvals & (1 << i)) bits.push(i);
    return { pda: publicKey.toBase58(), campaign: idByPda.get(a.campaign.toBase58()) ?? 0, nonce: n(a.nonce), kind: a.kind === 1 ? "close" : "rotate", old: a.old.toBase58(), new: a.new.toBase58(), approvals: bits, done: a.done, time: n(a.createdAt) };
  });
  registerTitles(campaigns);
  return { campaigns: campaigns.sort((a, b) => a.id - b.id), donations, invoices, badges, proposals, registry, extra: [], fetchedAt: Date.now() };
}

// ---------------------------------------------------------------- writes
export async function sendTx(tx: Transaction, signers: Keypair[]) {
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash();
  tx.feePayer = signers[0].publicKey;
  tx.recentBlockhash = blockhash;
  tx.sign(...signers);
  const sig = await conn.sendRawTransaction(tx.serialize(), { maxRetries: 5 });
  void lastValidBlockHeight;
  await confirmTx(conn, sig);
  invalidate();
  await logServerTx(tx, signers.map((k) => k.publicKey.toBase58()), sig, CHAIN.sandboxDesk);
  return sig;
}

/** Builds an execute ix (and the payee's token account if missing). */
export async function executeIxs(campaign: CampaignView, inv: InvoiceView, payer: PublicKey = keys.org.publicKey) {
  const p = programAs(keys.org);
  const mint = new PublicKey(campaign.mint);
  const payee = new PublicKey(inv.payee);
  const payeeAta = getAssociatedTokenAddressSync(mint, payee);
  const camp = new PublicKey(campaign.pda);
  return [
    createAssociatedTokenAccountIdempotentInstruction(payer, payeeAta, payee, mint),
    await p.methods
      .execute()
      .accounts({
        payer,
        campaign: camp,
        invoice: new PublicKey(inv.pda),
        mint,
        vault: vaultPda(camp),
        payeeToken: payeeAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      // v5: the campaign settings ride along (closure, deadline and auditor timeout are enforced on chain);
      // v6: so do the new-rules account and the payee's supplier entry (only read under the new rules)
      .remainingAccounts([{ pubkey: extPda(camp), isSigner: false, isWritable: false }, ...ruleAccounts(camp, payee, campaign.rules?.independent), ...zakatAccounts(camp, new PublicKey(inv.pda)), ...approvalAccounts(camp, new PublicKey(inv.pda), campaign.signers)])
      .instruction(),
  ];
}

export { CHAIN };
