// Campaigns a verified organization opens from its OWN wallet, on the new rules. The server checks the
// wallet's role, builds one unsigned transaction (create the campaign and adopt the rules together) and
// hands it back; it never signs for the charity or for any signer. After the wallet sent it, the server
// reads the campaign back from Solana and keeps only the words the chain has no room for.
import "server-only";
import { BN } from "@anchor-lang/core";
import { Keypair, PublicKey, SystemProgram, Transaction, VersionedTransaction } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { CATEGORY_PHOTO, type CampaignMeta } from "./catalog";
import { CHAIN, USDC_MINT, campaignPda, independentPda, rulesPda, toUnits } from "./chain";
import { CHARITY_MAX_ID, CHARITY_MIN_ID, THRESHOLD, draftProblem, isCharityId, signerProblem, type OpenDraft } from "./openRules";
import { listOrgs } from "./orgs";
import { conn, getState, invalidate, programAs } from "./server";
import { CHARITY_KEY } from "./charityStore";
import { update } from "./store";

/** The organization the desk verified for this wallet. Samples and pending applications do not count. */
export async function verifiedOrgOf(address: string) {
  return Object.values(await listOrgs()).find((o) => o.status === "verified" && o.wallet === address) ?? null;
}

const MIN_SOL = 12_000_000; // rent for the campaign, its vault and its rules, plus the fee

export async function buildOpen(authority: string, draft: OpenDraft, signers: string[], independent: string) {
  const bad = draftProblem(draft) ?? signerProblem(signers, independent, authority, (await getState(0)).registry);
  if (bad) throw new Error(bad);
  const me = new PublicKey(authority);
  if ((await conn.getBalance(me)) < MIN_SOL) throw new Error("Your wallet needs about 0.012 devnet SOL to open the campaign (rent and the network fee).");
  const id = CHARITY_MIN_ID + Math.floor(Math.random() * (CHARITY_MAX_ID - CHARITY_MIN_ID));
  const campaign = campaignPda(id);
  const p = programAs(Keypair.generate()); // only encodes instructions; this key signs nothing
  const tx = new Transaction().add(
    await p.methods
      .createCampaign(new BN(id), draft.category, !!draft.urgent, toUnits(Math.round(draft.goalUsd)), draft.title.trim(), signers.map((s) => new PublicKey(s)), THRESHOLD, new PublicKey(CHAIN.auditor))
      .accounts({ authority: me, mint: USDC_MINT, tokenProgram: TOKEN_PROGRAM_ID })
      .instruction(),
    await p.methods.adoptRules().accounts({ authority: me, campaign, independent: independentPda(new PublicKey(independent)), rules: rulesPda(campaign), systemProgram: SystemProgram.programId }).instruction()
  );
  tx.feePayer = me;
  tx.recentBlockhash = (await conn.getLatestBlockhash("confirmed")).blockhash;
  const sim = await conn.simulateTransaction(new VersionedTransaction(tx.compileMessage()), { sigVerify: false, replaceRecentBlockhash: true });
  if (sim.value.err) throw new Error((sim.value.logs ?? []).join("\n").match(/Error Message: ([^\n]+)/)?.[1] ?? "Solana would refuse this transaction. Check your wallet's devnet SOL and try again.");
  return { id, transaction: tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64") };
}

/** Title, cause, goal and rules come from the chain; only the story and the place come from the form. */
export async function recordOpen(authority: string, id: number, words: { location: string; blurb: string }): Promise<CampaignMeta> {
  if (!isCharityId(id)) throw new Error("Unknown campaign.");
  const org = await verifiedOrgOf(authority);
  if (!org) throw new Error("This wallet's organization is not verified.");
  const c = (await getState(0)).campaigns.find((x) => x.id === id);
  if (!c) throw new Error("The campaign is not on Solana yet. Wait a few seconds and try again.");
  if (c.authority !== authority) throw new Error("This campaign belongs to another wallet.");
  if (!c.rules) throw new Error("This campaign is not on the new rules.");
  if (![USDC_MINT.toBase58(), CHAIN.mint].includes(c.mint)) throw new Error("This campaign holds a token WhiteDon does not know.");
  const meta: CampaignMeta = {
    id,
    slug: (c.title.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 40) || "campaign") + "-" + id,
    title: c.title,
    category: c.category,
    urgent: c.urgent,
    goalUsd: c.goal,
    location: String(words.location ?? "").trim().slice(0, 60) || "Place not given",
    org: org.name,
    blurb: String(words.blurb ?? "").trim().slice(0, 280),
    photo: CATEGORY_PHOTO[c.category],
    pin: { x: 20 + ((id * 37) % 60), y: 25 + ((id * 23) % 45) },
  };
  await update<Record<string, CampaignMeta>>(CHARITY_KEY, {}, (m) => void (m[id] = meta));
  invalidate();
  return meta;
}
