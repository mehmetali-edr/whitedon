// R03 settlement simulation: the server side (store, chain and the partner's test key). Server only.
import "server-only";
import fs from "node:fs";
import path from "node:path";
import { AnchorProvider } from "@anchor-lang/core";
import { Keypair, PublicKey, Transaction } from "@solana/web3.js";
import bs58 from "bs58";
import cfg from "../chain-config.json";
import { PROGRAM_ID, RPC, campaignPda, getProgram, vaultPda } from "../chain";
import { buildDonateTx } from "../donateTx";
import { MEMO_PROGRAM, memoIx } from "../memo";
import { conn } from "../server";
import { store, update } from "../store";
import { WORK_PREFIX, demoTtl } from "../workStore";
import { tapConfig } from "../payments/tap";
import { clusterOf, simProblem, type GiftSeen, type Settlement, type SimEnv } from "./model";
import { settler, type ChainPort, type StorePort } from "./engine";

const key = (k: string) => WORK_PREFIX + "settle:" + k;

/** The partner's test key: GUEST_SETTLEMENT_KEY (JSON secret key array) on a preview, or ../.keys locally. Used for nothing else. */
let partnerCache: Keypair | null | undefined;
export function partnerKey(): Keypair | null {
  if (partnerCache !== undefined) return partnerCache;
  try {
    const raw = process.env.GUEST_SETTLEMENT_KEY ?? (process.env.VERCEL ? null : fs.readFileSync(path.resolve(process.cwd(), "..", ".keys", "settlement-partner.json"), "utf8"));
    partnerCache = raw ? Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw))) : null;
  } catch {
    partnerCache = null;
  }
  return partnerCache;
}

let genesis: string | null = null;
async function genesisHash() {
  if (!genesis) genesis = await conn.getGenesisHash().catch(() => null);
  return genesis;
}

/** The payment provider is in test mode: the simulated provider, a Tap test key, the N-Genius sandbox. */
function providerTest() {
  if (process.env.NGENIUS_API_KEY && process.env.NGENIUS_OUTLET_REF) return (process.env.NGENIUS_API_BASE || "https://api-gateway.sandbox.ngenius-payments.com").includes("sandbox");
  const tap = tapConfig();
  return tap.key ? tap.key.startsWith("sk_test_") : true;
}

export async function simEnv(): Promise<SimEnv> {
  return { flag: process.env.GUEST_SETTLEMENT_SIM, program: PROGRAM_ID.toBase58(), liveProgram: cfg.programId, genesis: await genesisHash(), rpc: RPC, providerTest: providerTest(), partnerKey: !!partnerKey() };
}
/** Why the simulation cannot run here, or null. Checked when the person confirms, and again before signing. */
export const simUnavailable = async () => simProblem(await simEnv());

const storePort: StorePort = {
  get: (k) => store.get<Settlement>(key(k)),
  update: (k, fn) => update<Settlement | null>(key(k), null, (cur) => fn(cur), demoTtl(key(k))),
};

function readOnly() {
  const w = { publicKey: Keypair.generate().publicKey, signTransaction: async <T,>(t: T) => t, signAllTransactions: async <T,>(t: T[]) => t };
  return getProgram(new AnchorProvider(conn, w, {}));
}

async function chainPort(): Promise<ChainPort> {
  const kp = partnerKey();
  if (!kp) throw new Error("The settlement partner's test key is not set here.");
  const cluster = clusterOf(await genesisHash(), RPC);
  const program = readOnly();
  return {
    program: PROGRAM_ID.toBase58(),
    cluster,
    partner: kp.publicKey.toBase58(),
    async campaign(id) {
      const pda = campaignPda(id);
      const c = await program.account.campaign.fetch(pda);
      return { pda: pda.toBase58(), mint: c.mint.toBase58() };
    },
    async build(plan) {
      // the real donate instruction, signed by the partner; whole token units only
      const tx: Transaction = await buildDonateTx(conn, kp.publicKey, [{ campaignId: plan.campaign, amount: Number(plan.units) / 1e6 }], plan.kind);
      tx.add(memoIx(kp.publicKey, plan.memo));
      const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
      tx.feePayer = kp.publicKey;
      tx.recentBlockhash = blockhash;
      tx.sign(kp);
      return { sig: bs58.encode(tx.signature!), blockhash, lastValid: lastValidBlockHeight, bytes: tx.serialize().toString("base64") };
    },
    async send(bytes) {
      await conn.sendRawTransaction(Buffer.from(bytes, "base64"), { skipPreflight: true, maxRetries: 0 });
    },
    async seen(a) {
      const st = (await conn.getSignatureStatuses([a.sig], { searchTransactionHistory: true })).value[0];
      const finalizedHeight = await conn.getBlockHeight("finalized").catch(() => null);
      // the partner's own signature history as a second look before anything is rebuilt
      const hist = st ? [] : await conn.getSignaturesForAddress(kp.publicKey, { limit: 50 }, "confirmed").catch(() => null);
      return { status: st ? { err: st.err } : null, finalizedHeight: hist === null ? null : finalizedHeight, inHistory: !!st || !!hist?.some((h) => h.signature === a.sig) };
    },
    async read(sig): Promise<GiftSeen> {
      const tx = await conn.getParsedTransaction(sig, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
      if (!tx) return { ok: false, cluster, programs: [], signers: [], memos: [], donation: null, vaultMint: null };
      const ixs = tx.transaction.message.instructions;
      const memos = ixs.filter((i) => i.programId.equals(MEMO_PROGRAM) && "parsed" in i && typeof i.parsed === "string").map((i) => (i as { parsed: string }).parsed);
      const donate = ixs.find((i) => i.programId.equals(PROGRAM_ID) && "accounts" in i) as { accounts: PublicKey[] } | undefined;
      let donation: GiftSeen["donation"] = null, vaultMint: string | null = null;
      if (donate) {
        const d = await program.account.donation.fetchNullable(donate.accounts[5]);
        if (d) donation = { pda: donate.accounts[5].toBase58(), campaign: d.campaign.toBase58(), donor: d.donor.toBase58(), amount: d.amount.toString(), kind: Number(d.kind) };
        const v = await conn.getParsedAccountInfo(vaultPda(donate.accounts[1])).catch(() => null);
        const info = (v?.value?.data as { parsed?: { info?: { mint?: string } } } | undefined)?.parsed?.info;
        vaultMint = info?.mint ?? null;
      }
      return { ok: !tx.meta?.err, cluster, programs: ixs.map((i) => i.programId.toBase58()), signers: tx.transaction.message.accountKeys.filter((k) => k.signer).map((k) => k.pubkey.toBase58()), memos, donation, vaultMint };
    },
    pause: (ms) => new Promise((r) => setTimeout(r, ms)),
  };
}

export const readSettlement = (k: string) => store.get<Settlement>(key(k));

/** After a payment was verified: AED only does nothing; the simulation settles once or records a bank event. */
export async function settleAfter(p: Parameters<ReturnType<typeof settler>["onPayment"]>[0]) {
  if (p.mode !== "settlement_sim") return null;
  // checked again before anything is signed: the flag, the program, the cluster, the provider, the key
  const why = await simUnavailable();
  if (why) {
    await storePort.update(p.key, (cur) => (cur && cur.state !== "verified" && cur.state !== "needs_review" ? { ...cur, blocked: why, updatedAt: Math.floor(Date.now() / 1000) } : cur));
    return readSettlement(p.key);
  }
  return settler(storePort, await chainPort()).onPayment(p);
}

/** A new synthetic quote for a blocked settlement (the old one expired): the person confirms it first. */
export async function setQuote(k: string, q: Settlement["quote"]) {
  return storePort.update(k, (cur) => (cur && cur.state === "planned" ? { ...cur, quote: q, blocked: undefined, events: [...cur.events, { at: q.at, note: `new synthetic quote confirmed: ${q.units} token units` }], updatedAt: q.at } : cur));
}

/** The partner's public address (for labels), or null. */
export const partnerAddress = () => partnerKey()?.publicKey.toBase58() ?? null;
