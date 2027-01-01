// R03 settlement simulation: the server side (store, chain and the partner's test key). Server only.
import "server-only";
import fs from "node:fs";
import path from "node:path";
import { Keypair, PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import cfg from "../chain-config.json";
import { PROGRAM_ID, RPC } from "../chain";
import { conn } from "../server";
import { store, update } from "../store";
import { WORK_PREFIX, demoTtl } from "../workStore";
import { tapConfig } from "../payments/tap";
import { clusterOf, simProblem, type Settlement, type SimEnv } from "./model";
import { settler, type ChainPort, type StorePort } from "./engine";
import { makeChainPort } from "./chainPort";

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
  return { flag: process.env.GUEST_SETTLEMENT_SIM, liveFlag: process.env.GUEST_SETTLEMENT_LIVE, program: PROGRAM_ID.toBase58(), liveProgram: cfg.programId, genesis: await genesisHash(), rpc: RPC, providerTest: providerTest(), partnerKey: !!partnerKey() };
}
/** Why the simulation cannot run here, or null. Checked when the person confirms, and again before signing. */
export const simUnavailable = async () => simProblem(await simEnv());

const storePort: StorePort = {
  get: (k) => store.get<Settlement>(key(k)),
  update: (k, fn) => update<Settlement | null>(key(k), null, (cur) => fn(cur), demoTtl(key(k))),
};

async function chainPort(): Promise<ChainPort> {
  const kp = partnerKey();
  if (!kp) throw new Error("The settlement partner's test key is not set here.");
  return makeChainPort(conn, kp, clusterOf(await genesisHash(), RPC));
}

/** The partner's test tokens and SOL, read now (kept 15 s); null when Solana cannot be read. */
let fundsSeen: { mint: string; at: number; v: { units: bigint; lamports: number } } | null = null;
export async function partnerFunds(mint: string): Promise<{ units: bigint; lamports: number } | null> {
  const kp = partnerKey();
  if (!kp) return null;
  if (fundsSeen && fundsSeen.mint === mint && Date.now() - fundsSeen.at < 15_000) return fundsSeen.v;
  try {
    const ata = getAssociatedTokenAddressSync(new PublicKey(mint), kp.publicKey);
    const [t, lamports] = await Promise.all([conn.getTokenAccountBalance(ata, "confirmed").then((r) => BigInt(r.value.amount)).catch((e) => { if (/could not find account/i.test(String((e as Error)?.message))) return BigInt(0); throw e; }), conn.getBalance(kp.publicKey, "confirmed")]);
    fundsSeen = { mint, at: Date.now(), v: { units: t, lamports } };
    return fundsSeen.v;
  } catch {
    return null;
  }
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
  return storePort.update(k, (cur) => (cur && cur.state === "planned" ? { ...cur, quote: q, blocked: undefined, events: [...cur.events, { at: q.at, note: `new test rate confirmed: ${q.units} token units` }], updatedAt: q.at } : cur));
}

/** The partner's public address (for labels), or null. */
export const partnerAddress = () => partnerKey()?.publicKey.toBase58() ?? null;
