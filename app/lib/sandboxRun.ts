"use client";
// The sandbox's set-up steps and the cheat, shared by the step-by-step page and the one-button run.
// Every step is signed here by the key of the role that acts; the server only funds the keys and runs
// the sandbox test registrar.
import { AnchorProvider, BN } from "@anchor-lang/core";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { PublicKey, Transaction, type Connection, type Keypair } from "@solana/web3.js";
import { CHAIN, MINT, campaignPda, confirmTx, fromUnits, getProgram, independentPda, invoicePda, ruleAccounts, short, supplierPda, toUnits, usd, vaultPda, vknFrom, witnessPda } from "./chain";
import { buildDonateTx } from "./donateTx";
import { ROLES, kp, newBox, pub, signWith, type Box, type Role } from "./sandbox";
import idl from "./idl/whitedon.json";
import { acceptSeatIx, adoptRulesIx } from "./v6";

export const GIFT = 120;
export const CHEAT_AMOUNT = 100;

export async function post<T>(body: unknown): Promise<T> {
  const r = await fetch("/api/sandbox", { method: "POST", body: JSON.stringify(body) });
  const j = await r.json();
  if (r.status === 429) throw new Error("This network used up its sandbox runs for now (3 an hour). Try again later, or read what the sandbox does below.");
  if (j.error) throw new Error(j.error);
  return j as T;
}

export const step = (b: Box, label: string, tx?: string): Box => ({ ...b, steps: [...b.steps, { label, tx }] });
export const programOf = (conn: Connection, k: Keypair) =>
  getProgram(new AnchorProvider(conn, { publicKey: k.publicKey, signTransaction: async (t) => signWith(t, k), signAllTransactions: async (ts) => ts.map((t) => signWith(t, k)) }, { commitment: "confirmed" }));

async function sign(conn: Connection, tx: Transaction, k: Keypair) {
  tx.feePayer = k.publicKey;
  tx.recentBlockhash = (await conn.getLatestBlockhash("confirmed")).blockhash;
  return signWith(tx, k).serialize();
}
/** Signs with one role's key, sends and waits. */
export async function sendAs(conn: Connection, tx: Transaction, k: Keypair) {
  const sig = await conn.sendRawTransaction(await sign(conn, tx, k));
  await confirmTx(conn, sig);
  return sig;
}

export async function makeBox(): Promise<Box> {
  const b = newBox();
  const { sig } = await post<{ sig: string }>({ action: "fund", addresses: Object.fromEntries(ROLES.map((r) => [r, pub(b, r).toBase58()])) });
  return step(b, `WhiteDon sent a little devnet SOL to each of the seven roles and 300 test dollars to the donor`, sig);
}

/** Independent signer, supplier and witness apply with their own keys, then the sandbox registrar verifies them. Skips what is done. */
export async function verifyRoles(conn: Connection, b: Box): Promise<Box> {
  const ind = kp(b, "signer2"), sup = kp(b, "supplier"), wit = kp(b, "witness");
  const tag = (k: Keypair) => short(k.publicKey.toBase58()); // each party's own address
  const p = programOf(conn, ind);
  const [i, s, w] = await Promise.all([
    p.account.independent.fetchNullable(independentPda(ind.publicKey)),
    p.account.supplier.fetchNullable(supplierPda(sup.publicKey)),
    p.account.witness.fetchNullable(witnessPda(wit.publicKey)),
  ]);
  if (i?.active && s?.active && w?.active) return b;
  const jobs: Promise<{ label: string; tx: string }>[] = [];
  if (!i) jobs.push((async () => ({
    label: "Independent signer applied to the registry with their own key",
    tx: await sendAs(conn, new Transaction().add(await p.methods.applyIndependent(`Sandbox accountant ${tag(ind)}`, "Independent signer, test role", "No firm, test data", "TEST-0001").accounts({ wallet: ind.publicKey, independent: independentPda(ind.publicKey) }).instruction()), ind),
  }))());
  if (!s) jobs.push((async () => ({
    label: "Supplier applied with a made-up name and a made-up tax number that passes the format check",
    tx: await sendAs(conn, new Transaction().add(await programOf(conn, sup).methods.applySupplier(`Sandbox supplier ${tag(sup)}`, [...new TextEncoder().encode(vknFrom(String(100000000 + Math.floor(Math.random() * 899999999))))], "Kestovar (fictional)").accounts({ wallet: sup.publicKey, supplier: supplierPda(sup.publicKey) }).instruction()), sup),
  }))());
  if (!w) jobs.push((async () => ({
    label: "Delivery witness applied: a title and an institution, no ID number",
    tx: await sendAs(conn, new Transaction().add(await programOf(conn, wit).methods.applyWitness(`Sandbox headman ${tag(wit)}`, "Sample distribution point", "Kestovar (fictional)").accounts({ wallet: wit.publicKey, witness: witnessPda(wit.publicKey) }).instruction()), wit),
  }))());
  let next = b;
  for (const j of await Promise.all(jobs)) next = step(next, j.label, j.tx);
  const { sig } = await post<{ sig: string }>({ action: "verify", addresses: { signer2: ind.publicKey.toBase58(), supplier: sup.publicKey.toBase58(), witness: wit.publicKey.toBase58() } });
  return step(next, "The sandbox test registrar verified all three (marked as sandbox entries on chain; real entries need the verification desk's own key)", sig);
}

export async function openTestCampaign(conn: Connection, b: Box): Promise<Box> {
  const charity = kp(b, "charity");
  const id = 1_000_000_000 + Math.floor(Math.random() * 1_000_000_000);
  const camp = campaignPda(id);
  const ix = await programOf(conn, charity)
    .methods.createCampaign(new BN(id), 0, false, toUnits(500), `Sandbox · winter kits ${short(charity.publicKey.toBase58())}`, (["signer0", "signer1", "signer2"] as Role[]).map((r) => pub(b, r)), 2, new PublicKey(CHAIN.auditor))
    .accounts({ authority: charity.publicKey, mint: MINT, tokenProgram: TOKEN_PROGRAM_ID })
    .instruction();
  // the new rules go on in the same transaction, before any gift can arrive
  const rules = await adoptRulesIx(conn, charity.publicKey, camp, pub(b, "signer2"));
  const sig = await sendAs(conn, new Transaction().add(ix, rules), charity);
  const next = step({ ...b, campaignId: id }, `Charity opened sandbox campaign #${id} on the new rules: 2 of 3 signers, and the independent signer must be one of them`, sig);
  const ind = kp(b, "signer2");
  return step(next, "The independent signer accepted the seat in their own wallet", await sendAs(conn, new Transaction().add(await acceptSeatIx(conn, ind.publicKey, camp)), ind));
}

export async function giveTestGift(conn: Connection, b: Box): Promise<Box> {
  const donor = kp(b, "donor");
  const sig = await sendAs(conn, await buildDonateTx(conn, donor.publicKey, [{ campaignId: b.campaignId!, amount: GIFT }]), donor);
  return step(b, `Donor gave ${usd(GIFT)}; it sits in the campaign's vault, which no person controls`, sig);
}

/** What this box's campaign has on chain: null when there is none. */
export async function boxCampaign(conn: Connection, b: Box | null) {
  if (!b?.campaignId) return null;
  const c = await programOf(conn, kp(b, "charity")).account.campaign.fetchNullable(campaignPda(b.campaignId));
  return c ? { raised: fromUnits(c.raised) } : null;
}

export type Refusal = {
  code: string;
  message: string;
  /** The failed transaction on Solana; undefined when it was refused in simulation and never sent. */
  tx?: string;
  /** What the vault holds, read before and after the attempt. */
  before: number;
  after: number;
};

/** The program's own error, read from its log lines. */
export function refusalFrom(logs: string[] | null | undefined): { code: string; message: string } | null {
  const m = (logs ?? []).join("\n").match(/Error Code: (\w+)\.[\s\S]*?Error Message: ([^\n]+?)\.?(?:\n|$)/);
  return m ? { code: m[1], message: m[2] } : null;
}

/** The charity invoices its own wallet. It is sent without the usual dry run, so the refusal is a real failed
 *  transaction that anyone can look up. No file: 32 random bytes stand in for the hash. */
export async function tryToCheat(conn: Connection, b: Box): Promise<{ box: Box; refusal: Refusal }> {
  const charity = kp(b, "charity");
  const camp = campaignPda(b.campaignId!);
  const vault = async () => Number((await conn.getTokenAccountBalance(vaultPda(camp), "confirmed")).value.uiAmount ?? 0);
  const before = await vault();
  const hash = crypto.getRandomValues(new Uint8Array(32));
  const ix = await programOf(conn, charity)
    .methods.submitInvoice([...hash], toUnits(CHEAT_AMOUNT), charity.publicKey, "Consulting fee", "sandbox:cheat")
    .accounts({ authority: charity.publicKey, campaign: camp, invoice: invoicePda(camp, hash) })
    .remainingAccounts(ruleAccounts(camp, charity.publicKey))
    .instruction();
  const tx = new Transaction().add(ix);
  // Dry run first: it tells a refusal by the program apart from a plain problem such as no SOL for fees.
  const raw = await sign(conn, tx, charity);
  const sim = await conn.simulateTransaction(tx);
  const why = refusalFrom(sim.value.logs);
  if (!sim.value.err) throw new Error("The program accepted it, which it should not. Please tell us.");
  if (!why) throw new Error("The attempt failed for another reason, so it proves nothing: " + JSON.stringify(sim.value.err).slice(0, 120));
  let sig: string | undefined;
  try {
    const s = await conn.sendRawTransaction(raw, { skipPreflight: true });
    for (let i = 0; i < 30 && !sig; i++) {
      const st = (await conn.getSignatureStatuses([s])).value[0];
      if (st?.err && st.confirmationStatus !== "processed") sig = s;
      else if (st && !st.err && st.confirmationStatus !== "processed") throw new Error("accepted");
      else await new Promise((r) => setTimeout(r, 1000));
    }
  } catch (e) {
    if ((e as Error).message === "accepted") throw new Error("The program accepted it, which it should not. Please tell us.");
    // not sent: the dry run's refusal still stands, and is shown as such
  }
  const after = await vault();
  const known = idl.errors.find((x) => x.name === why.code);
  const refusal: Refusal = { code: why.code, message: known?.msg ?? why.message, tx: sig, before, after };
  return { box: step(b, `Charity tried to invoice its own wallet: refused by the program (${refusal.message})${sig ? "" : ", in simulation"}`, sig), refusal };
}
