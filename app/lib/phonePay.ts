// Phone giving, server side: one donate transaction builder behind both the Solana Pay
// transaction request (QR → the wallet app POSTs its address) and the Blink (Solana Actions).
// The server only builds the transaction; the donor's wallet signs and sends it. A random
// `reference` key rides along so the /give page can see the payment land on chain.
import "server-only";
import { Keypair, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { archived, metaBySlug, type CampaignMeta } from "./catalog";
import { buildDonateTx, KIND, needsOf } from "./donateTx";
import { ended, isUsdc } from "./chain";
import { refreshCharityMetas } from "./charityStore";
import { listOrgs } from "./orgs";
import { canTakeGifts } from "./orgTypes";
import { conn, getState, loadRegistry } from "./server";
import { tokenBalanceOf } from "./tokenBalance";

export const MAX_PHONE_GIFT = 5000;
export const PRESETS = [10, 25, 50];

export async function findCampaign(slug: string): Promise<CampaignMeta | undefined> {
  const known = metaBySlug(slug);
  if (known) return known;
  await refreshCharityMetas(); // opened by an organization since this server instance started
  return loadRegistry().find((c) => c.slug === slug);
}

export function parseAmount(v: unknown) {
  const n = Math.round(Number(v) * 100) / 100;
  if (!(n >= 1) || n > MAX_PHONE_GIFT) throw new Error(`Choose an amount between $1 and $${MAX_PHONE_GIFT}.`);
  return n;
}

export function parseKey(v: unknown, what = "wallet address") {
  try {
    return new PublicKey(String(v));
  } catch {
    throw new Error(`Invalid ${what}.`);
  }
}

/** Builds the unsigned donate transaction for a phone wallet; checks the org and the balances first. */
export async function phoneTx(slug: string, account: PublicKey, amount: number, reference?: PublicKey) {
  const meta = await findCampaign(slug);
  if (!meta) throw new Error("Campaign not found.");
  if (archived(meta.id)) throw new Error("This campaign is in the archive and takes no new gifts.");
  if (!canTakeGifts(await listOrgs(), meta.org)) throw new Error(`${meta.org} is not verified yet, so this campaign takes no donations.`);
  // the same close / deadline rule as the program and the web page (the program refuses it anyway)
  if (await closedNow(meta.id)) throw new Error("This campaign is closed or past its deadline and takes no new gifts.");
  const ref = reference ?? Keypair.generate().publicKey;
  const tx = await buildDonateTx(conn, account, [{ campaignId: meta.id, amount }], KIND.gift, ref);
  const [mint] = [...needsOf(tx).keys()];
  const [sol, bal] = await Promise.all([conn.getBalance(account), tokenBalanceOf(conn, account, mint)]);
  if (sol < 0.003 * LAMPORTS_PER_SOL) throw new Error("Your wallet needs a little devnet SOL for fees. Get test dollars at whitedon.vercel.app first.");
  if (bal + 1e-9 < amount)
    throw new Error(
      isUsdc(mint)
        ? `You have $${bal.toFixed(2)} in devnet USDC; this gift needs $${amount}. Get free test USDC at faucet.circle.com (Solana Devnet).`
        : `You have $${bal.toFixed(2)} in test dollars; this gift needs $${amount}. Use “Get test dollars” on the site first.`
    );
  tx.feePayer = account;
  tx.recentBlockhash = (await conn.getLatestBlockhash("confirmed")).blockhash;
  const transaction = tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64");
  return { transaction, message: `Thank you! $${amount} goes into the ${meta.title} vault. Nobody can spend it until the signers approve a delivery.`, meta, reference: ref.toBase58() };
}

/** The first transaction that carries the reference key, if any. */
export async function findByReference(reference: PublicKey) {
  const sigs = await conn.getSignaturesForAddress(reference, { limit: 1 }, "confirmed");
  const s = sigs[0];
  if (!s) return { status: "waiting" as const };
  return s.err ? { status: "failed" as const, tx: s.signature, error: JSON.stringify(s.err) } : { status: "done" as const, tx: s.signature };
}

/** Closed or past its deadline, from the chain state (Blink, Solana Pay and the web use this rule). */
export async function closedNow(id: number) {
  const c = (await getState().catch(() => null))?.campaigns.find((x) => x.id === id);
  return !!c && ended(c);
}
