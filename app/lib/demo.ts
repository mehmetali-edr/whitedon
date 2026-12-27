// Demo mode: the whole WhiteDon story as six real devnet transactions.
import "server-only";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { Keypair, PublicKey, Transaction } from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  createMintToInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { CHAIN, MINT, ruleAccounts, badgePda, campaignPda, donationPda, invoicePda, toUnits, vaultPda } from "./chain";
import { openCampaign } from "./campaignAgent";
import { auditInvoice } from "./auditor";
import { executeIxs, getState, keys, loadKey, loadRegistry, programAs, saveRegistry, sendTx } from "./server";

const FILE = process.env.VERCEL ? "/tmp/whitedon-data/demo.json" : path.resolve(process.cwd(), ".data", "demo.json");
type Demo = { campaignId?: number; slug?: string; fair?: string; inflated?: string; donor?: string; txs: Record<string, string[]> };
const read = (): Demo => {
  try {
    return JSON.parse(fs.readFileSync(FILE, "utf8"));
  } catch {
    return { txs: {} };
  }
};
const write = (d: Demo) => {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(d, null, 2));
};
const donorKey = (i: number): Keypair =>
  loadKey(`donor-${i}`);

export const STEPS = ["campaign", "donate", "invoices", "audit", "sign", "impact"] as const;
export type Step = (typeof STEPS)[number];

export function demoState() {
  return read();
}

export async function runStep(step: Step) {
  const d = read();
  const org = keys.org;
  const need = (ok: unknown, what: string) => {
    if (!ok) throw new Error(`Run the "${what}" step first.`);
  };

  if (step === "campaign") {
    const { meta, sig } = await openCampaign({
      title: "Flash flood relief in Fernoska",
      category: 0,
      urgent: true,
      goalUsd: 20000,
      location: "Fernoska, fictional place",
      org: "Fernoska Relief Volunteers",
      blurb: "Overnight floods left 80 families without shelter. Tents, blankets and food parcels handed to each family for the first two weeks.",
      lines: [],
      mode: "rules",
    }, MINT); // the demo mints tUSD to its donors, so its campaign holds tUSD
    write({ campaignId: meta.id, slug: meta.slug, txs: { campaign: [sig] } });
    return { text: `Campaign agent opened "${meta.title}" as campaign #${meta.id}, with 3 signers and the AI Auditor.`, txs: [sig], link: `/campaign/${meta.slug}` };
  }

  need(d.campaignId, "campaign");
  const campaign = campaignPda(d.campaignId!);

  if (step === "donate") {
    const gifts = [5000, 2500, 1500];
    const txs: string[] = [];
    const p = programAs(org);
    for (let i = 0; i < gifts.length; i++) {
      const donor = donorKey(3 + i);
      const ata = getAssociatedTokenAddressSync(MINT, donor.publicKey);
      const c = await p.account.campaign.fetch(campaign);
      const tx = new Transaction()
        .add(createAssociatedTokenAccountIdempotentInstruction(org.publicKey, ata, donor.publicKey, MINT))
        .add(createMintToInstruction(MINT, ata, org.publicKey, toUnits(gifts[i]).toNumber()))
        .add(
          await p.methods
            .donate(toUnits(gifts[i]), 0)
            .accounts({ donor: donor.publicKey, campaign, mint: MINT, vault: vaultPda(campaign), donorToken: ata, donation: donationPda(campaign, c.donationCount.toNumber()), tokenProgram: TOKEN_PROGRAM_ID })
            .instruction()
        );
      txs.push(await sendTx(tx, [org, donor]));
    }
    write({ ...d, donor: donorKey(3).publicKey.toBase58(), txs: { ...d.txs, donate: txs } });
    return { text: "Three donors gave $5,000, $2,500 and $1,500. Each gift wrote a public receipt and went straight into the program-owned vault.", txs };
  }

  if (step === "invoices") {
    const lines = [
      { key: "fair", desc: "30 × Food parcel (family, 1 week) @ $45", amount: 1350, payee: 1 },
      { key: "inflated", desc: "40 × Family tent (4-person) @ $320", amount: 12800, payee: 2 },
    ];
    const txs: string[] = [];
    const out: Record<string, string> = {};
    for (const l of lines) {
      const hash = createHash("sha256").update(`demo:${d.campaignId}:${l.desc}:${Date.now()}`).digest();
      const pda = invoicePda(campaign, hash);
      const ix = await programAs(org)
        .methods.submitInvoice([...hash], toUnits(l.amount), new PublicKey(CHAIN.suppliers[l.payee]), l.desc, `ipfs://whitedon-demo/${hash.toString("hex").slice(0, 16)}`)
        .remainingAccounts(ruleAccounts(campaign, new PublicKey(CHAIN.suppliers[l.payee])))
        .accounts({ authority: org.publicKey, campaign, invoice: pda })
        .instruction();
      txs.push(await sendTx(new Transaction().add(ix), [org]));
      out[l.key] = pda.toBase58();
    }
    write({ ...d, fair: out.fair, inflated: out.inflated, txs: { ...d.txs, invoices: txs } });
    return { text: "The organiser submitted two supplier invoices: 30 food parcels at $45, handed to each family, and 40 tents at $320 each.", txs };
  }

  if (step === "audit") {
    need(d.fair && d.inflated, "invoices");
    const state = await getState(0);
    const notes = [];
    for (const pda of [d.fair!, d.inflated!]) {
      const inv = state.invoices.find((i) => i.pda === pda);
      if (inv && !inv.audited) notes.push(await auditInvoice(inv, state));
    }
    write({ ...d, txs: { ...d.txs, audit: notes.map((n) => n.tx!).filter(Boolean) } });
    const held = notes.find((n) => n.hold);
    return {
      text: held ? `AI Auditor: food parcels look fair. Tents held, risk ${held.score}/100. ${held.verdict}` : "AI Auditor reviewed both invoices.",
      txs: notes.map((n) => n.tx!).filter(Boolean),
      link: "/review",
    };
  }

  if (step === "sign") {
    need(d.fair && d.inflated, "invoices");
    const state = await getState(0);
    const c = state.campaigns.find((x) => x.id === d.campaignId)!;
    const fair = state.invoices.find((i) => i.pda === d.fair)!;
    const s0 = keys.signer(0), s1 = keys.signer(1), s2 = keys.signer(2);
    const acc = (s: Keypair, inv: string) => ({ signer: s.publicKey, campaign, invoice: new PublicKey(inv) });
    const veto = await sendTx(
      new Transaction().add(await programAs(s2).methods.veto().accounts(acc(s2, d.inflated!)).instruction()),
      [org, s2]
    );
    const pay = await sendTx(
      new Transaction()
        .add(await programAs(s0).methods.approve().accounts(acc(s0, d.fair!)).instruction())
        .add(await programAs(s1).methods.approve().accounts(acc(s1, d.fair!)).instruction())
        .add(...(await executeIxs(c, fair))),
      [org, s0, s1]
    );
    write({ ...d, txs: { ...d.txs, sign: [veto, pay] } });
    return { text: "The community representative vetoed the tents, so $12,800 stays in the vault. Two signers approved the food parcels and the supplier was paid in the same transaction.", txs: [veto, pay], link: "/ledger" };
  }

  // impact: the first donor claims the Helping Hand badge with their receipt
  need(d.donor, "donate");
  const donor = donorKey(3);
  const state = await getState(0);
  const receipt = state.donations.find((x) => x.donor === d.donor && x.campaign === d.campaignId);
  const txs: string[] = [];
  const owned = state.badges.some((b) => b.owner === d.donor && b.category === 0);
  if (receipt && !owned) {
    const ix = await programAs(donor)
      .methods.claimBadge(0)
      .accounts({ donor: donor.publicKey, campaign, donation: new PublicKey(receipt.pda), badge: badgePda(donor.publicKey, 0) })
      .instruction();
    txs.push(await sendTx(new Transaction().add(ix), [donor]));
  }
  write({ ...d, txs: { ...d.txs, impact: txs } });
  return { text: "The $5,000 donor can now see exactly which food parcels their money bought, what was stopped, and holds a soulbound Helping Hand badge.", txs, link: `/impact?wallet=${d.donor}` };
}

/** Removes the demo campaign from the site (its chain history stays). */
export function resetDemo() {
  const d = read();
  if (d.campaignId) saveRegistry(loadRegistry().filter((m) => m.id !== d.campaignId));
  write({ txs: {} });
}
