// Opens the six showcase campaigns on devnet on the NEW rules (v6) and plays their sample stories.
// Safe to run again: every step first looks at the chain and skips what is already there.
//
//   npx tsx --conditions=react-server --env-file=.env.local scripts/seed-showcase-v6.mts --dry-run
//   npx tsx --conditions=react-server --env-file=.env.local scripts/seed-showcase-v6.mts
//
// Test roles only. The independent signer, the witness and the suppliers are verified by the SANDBOX
// registrar, so the chain itself marks them as test entries. The real verification desk key
// (.keys/desk.json) is never read here. The independent's and the witness' keys are made on this
// machine in .keys/ (git-ignored) and are not on the web server.
import "server-only";
delete process.env.GEMINI_API_KEY; // the Auditor's rules decide, so a re-run gives the same verdicts
delete process.env.ANTHROPIC_API_KEY;
import { createHash } from "node:crypto";
import fs from "node:fs";
import { BN } from "@anchor-lang/core";
import { Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, type TransactionInstruction } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction, createMintToInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { CHAIN, MINT, asnafTagPda, zakatLedgerPda, campaignPda, configPda, deliveryAccounts, deliveryPda, donationPda, explorer, independentPda, invoicePda, ruleAccounts, rulesPda, supplierPda, toUnits, vaultPda, witnessPda, type InvoiceView } from "../lib/chain";
import { SHOWCASE_IDS, metaById } from "../lib/catalog";
import { SUPPLIERS } from "../lib/suppliers";
import { auditInvoice } from "../lib/auditor";
import { conn, executeIxs, getState, keys, loadKey, programAs, sendTx } from "../lib/server";
import { STORY, describe, invoicesOf, type Invoice } from "./showcase-data.mts";

const DRY = process.argv.includes("--dry-run");
const KEYS = "../.keys/";
let plannedSol = 0;
const say = (s: string) => console.log((DRY ? "[dry] " : "") + s);

/** A local-only test key: loaded, or made once. */
function localKey(name: string) {
  const f = `${KEYS}${name}.json`;
  if (fs.existsSync(f)) return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(f, "utf8"))));
  const k = Keypair.generate();
  if (DRY) say(`would make the key ${name} in .keys/`);
  else fs.writeFileSync(f, JSON.stringify([...k.secretKey]));
  return k;
}
const org = keys.org, auditor = keys.auditor, field = keys.signer(0), community = keys.signer(2);
const independent = localKey("showcase-independent"), witness = localKey("showcase-witness");
const suppliers = SUPPLIERS.map((s, i) => {
  const k = loadKey(`supplier-${i}`);
  if (k.publicKey.toBase58() !== s.key) throw new Error(`supplier-${i} does not match lib/suppliers.ts`);
  return k;
});
const registrar = keys.sandboxDesk;

async function run(what: string, ixs: TransactionInstruction[], signers: Keypair[]) {
  if (DRY) return say(what);
  const sig = await sendTx(new Transaction().add(...ixs), signers);
  console.log(`  ok ${what}  ${explorer("tx", sig)}`);
}
const exists = async (k: PublicKey) => !!(await conn.getAccountInfo(k));

async function fund(k: Keypair, sol: number, who: string) {
  const have = (await conn.getBalance(k.publicKey)) / LAMPORTS_PER_SOL;
  if (have >= sol * 0.6) return;
  plannedSol += sol - have;
  await run(`fund ${who} with ${(sol - have).toFixed(3)} SOL`, [SystemProgram.transfer({ fromPubkey: org.publicKey, toPubkey: k.publicKey, lamports: Math.round((sol - have) * LAMPORTS_PER_SOL) })], [org]);
}

// ---------------------------------------------------------------- the test roles
async function role(seed: "independent" | "supplier" | "witness", k: Keypair, apply: () => Promise<TransactionInstruction>, what: string) {
  const pda = seed === "independent" ? independentPda(k.publicKey) : seed === "supplier" ? supplierPda(k.publicKey) : witnessPda(k.publicKey);
  const p = programAs(registrar);
  const entry = (await exists(pda)) ? await p.account[seed].fetch(pda) : null;
  if (entry?.active) {
    if (!entry.sandbox) throw new Error(`${what} is not a sandbox entry; stopping.`);
    return say(`${what}: already a sandbox entry`);
  }
  if (!entry) await run(`${what} applies with its own key`, [await apply()], [k]);
  const kind = { independent: 0, supplier: 1, witness: 2 }[seed];
  await run(`${what}: verified by the sandbox registrar`, [await p.methods.verifyEntry(kind, true).accounts({ desk: registrar.publicKey, config: configPda(), entry: pda }).instruction()], [org, registrar]);
}

const bal = (await conn.getBalance(org.publicKey)) / LAMPORTS_PER_SOL;
console.log(`org ${org.publicKey.toBase58()} has ${bal.toFixed(3)} SOL; independent ${independent.publicKey.toBase58()}, witness ${witness.publicKey.toBase58()}`);
if (bal < 0.5) throw new Error("Not enough devnet SOL on the org key (0.5 needed). Top it up first.");
for (const id of SHOWCASE_IDS) for (const i of invoicesOf(id)) if (!fs.existsSync(`public/samples/${i.file}.pdf`)) throw new Error(`Missing ${i.file}.pdf: run scripts/make-samples.mts first.`);

await fund(independent, 0.02, "test accountant");
await fund(witness, 0.02, "test witness");
await fund(community, 0.01, "community signer");
await fund(field, 0.01, "field signer");
for (const [i, s] of suppliers.entries()) await fund(s, 0.01, `test supplier ${i}`);
for (let i = 0; i < 6; i++) await fund(loadKey(`donor-${i}`), 0.02, `donor ${i}`);

await role("independent", independent, () => programAs(independent).methods.applyIndependent("Test accountant (sample role)", "Independent signer, test role", "No firm, test data", "TEST-0001")
  .accounts({ wallet: independent.publicKey, independent: independentPda(independent.publicKey) }).instruction(), "Test accountant");
await role("witness", witness, () => programAs(witness).methods.applyWitness("Test village headman (sample role)", "Sample distribution point", "Kestovar (fictional)")
  .accounts({ wallet: witness.publicKey, witness: witnessPda(witness.publicKey) }).instruction(), "Test witness");
for (const [i, k] of suppliers.entries()) {
  const s = SUPPLIERS[i];
  await role("supplier", k, () => programAs(k).methods.applySupplier(s.name, [...Buffer.from(s.vkn)], `${s.city} (fictional)`)
    .accounts({ wallet: k.publicKey, supplier: supplierPda(k.publicKey) }).instruction(), s.name);
}

// ---------------------------------------------------------------- the campaigns
async function open(id: number) {
  const m = metaById(id)!;
  const c = campaignPda(id);
  const p = programAs(org);
  if (!(await exists(c))) {
    plannedSol += 0.01;
    await run(`open ${id} "${m.title}" on the new rules`, [
      await p.methods.createCampaign(new BN(id), m.category, m.urgent, toUnits(m.goalUsd), m.title, [field.publicKey, independent.publicKey, community.publicKey], 2, new PublicKey(CHAIN.auditor))
        .accounts({ authority: org.publicKey, mint: MINT, tokenProgram: TOKEN_PROGRAM_ID }).instruction(),
      await p.methods.adoptRules().accounts({ authority: org.publicKey, campaign: c, independent: independentPda(independent.publicKey), rules: rulesPda(c), systemProgram: SystemProgram.programId }).instruction(),
    ], [org]);
  }
  const rules = (await exists(rulesPda(c))) ? await p.account.rules.fetch(rulesPda(c)) : null;
  if (!rules?.accepted) await run(`independent accepts the seat of ${id}`, [await programAs(independent).methods.acceptSeat().accounts({ independent: independent.publicKey, campaign: c, rules: rulesPda(c) }).instruction()], [independent]);
}

async function invoice(id: number, i: Invoice) {
  const c = campaignPda(id);
  const file = fs.readFileSync(`public/samples/${i.file}.pdf`);
  const hash = createHash("sha256").update(file).digest();
  const pda = invoicePda(c, hash);
  const payee = suppliers[i.supplier].publicKey;
  const what = `${describe(i)} for ${id}`;
  const view = async () => (await getState(0)).invoices.find((x) => x.pda === pda.toBase58());
  if (!(await exists(pda))) {
    plannedSol += 0.004;
    await run(`invoice ${what} (sha256 of ${i.file}.pdf)`, [
      await programAs(org).methods.submitInvoice([...hash], toUnits(i.qty * i.unit), payee, describe(i), `/samples/${i.file}.pdf`)
        .accounts({ authority: org.publicKey, campaign: c, invoice: pda }).remainingAccounts(ruleAccounts(c, payee, independent.publicKey)).instruction(),
    ], [org]);
  }
  // v8: tag the asnaf class before the payout, so the campaign's zakat may pay it
  // only a pending invoice with no approval yet can be tagged (v9.1); an invoice paid before tags existed stays untagged
  const cur = DRY ? undefined : await view();
  const taggable = !cur || (cur.status === "pending" && (cur.approvals?.length ?? 0) === 0);
  if (i.asnaf && !(await exists(zakatLedgerPda(c)))) {
    await run(`zakat ledger for ${id}`, [await programAs(org).methods.initZakatLedger().accounts({ payer: org.publicKey, campaign: c, ledger: zakatLedgerPda(c), systemProgram: SystemProgram.programId }).instruction()], [org]);
  }
  if (i.asnaf && taggable && !(await exists(asnafTagPda(pda)))) {
    await run(`tag ${what} with asnaf ${i.asnaf}`, [
      await programAs(org).methods.tagAsnaf(i.asnaf).accounts({ authority: org.publicKey, campaign: c, invoice: pda, tag: asnafTagPda(pda), systemProgram: SystemProgram.programId }).instruction(),
    ], [org]);
  } else if (i.asnaf && !taggable) say(`${what}: already ${cur?.status} before tags existed, stays untagged`);
  if (DRY) return say(`${what}: Auditor, then ${i.end}${i.photo ? `, then delivery confirmed with ${i.photo}` : ""}`);

  let inv = await view();
  if (!inv) throw new Error("The new invoice is not readable yet; run the script again.");
  if (!inv.audited) {
    const note = await auditInvoice(inv, await getState(0));
    console.log(`  ok Auditor on ${what}: risk ${note.score}, hold ${note.hold}`);
    seedNote(inv, note);
    inv = (await view())!;
  }
  if (inv.aiHeld !== (i.end !== "paid")) throw new Error(`Unexpected verdict on ${what}: held=${inv.aiHeld}. Stopping.`);
  const acc = (k: Keypair) => ({ signer: k.publicKey, campaign: c, invoice: pda });
  if (inv.status === "pending" && i.end === "vetoed")
    await run(`independent vetoes ${what}`, [await programAs(independent).methods.veto().accounts(acc(independent)).instruction()], [org, independent]);
  if (inv.status === "pending" && i.end === "paid") {
    if (!inv.approvals.includes(0)) await run(`field coordinator approves ${what}`, [await programAs(field).methods.approve().accounts(acc(field)).instruction()], [org, field]);
    if (!inv.approvals.includes(1)) await run(`independent approves ${what}`, [await programAs(independent).methods.approve().accounts(acc(independent)).instruction()], [org, independent]);
    const s = await getState(0);
    await run(`program pays ${what}`, await executeIxs(s.campaigns.find((x) => x.id === id)!, (await view())!), [org]);
  }
  if (i.photo && !(await exists(deliveryPda(pda, witness.publicKey)))) {
    const photo = createHash("sha256").update(fs.readFileSync(`public/samples/${i.photo}`)).digest();
    await run(`witness confirms ${what} with the photo's sha256`, [
      await programAs(witness).methods.confirmDelivery([...photo], i.qty, 0)
        .accounts({ witness: witness.publicKey, witnessReg: witnessPda(witness.publicKey), invoice: pda, delivery: deliveryPda(pda, witness.publicKey), systemProgram: SystemProgram.programId })
        .remainingAccounts(deliveryAccounts(c, independent.publicKey)).instruction(),
    ], [witness]);
  }
}

/** The Auditor's words live off chain; ship them with the site. */
function seedNote(inv: InvoiceView, note: object) {
  const f = "lib/seed-data/notes.json";
  const n = JSON.parse(fs.readFileSync(f, "utf8"));
  n.audits[inv.pda] = note;
  fs.writeFileSync(f, JSON.stringify(n, null, 2) + "\n");
}

for (const id of SHOWCASE_IDS) {
  console.log(`campaign ${id} ${campaignPda(id).toBase58()}`);
  await open(id);
  const c = campaignPda(id);
  let g = 0, fresh = false;
  // Strangers may have given too: a gift of the story counts as done when that donor and amount exist.
  const done = (await getState(0)).donations.filter((d) => d.campaign === id).map((d) => `${d.donor}:${d.amount}`);
  for (const s of STORY[id]) {
    if ("wait" in s) {
      if (fresh && !DRY) await new Promise((r) => setTimeout(r, s.wait * 1000));
    } else if ("invoice" in s) await invoice(id, s.invoice);
    else {
      g++;
      const donor = loadKey(`donor-${s.gift.donor}`);
      const at = done.indexOf(`${donor.publicKey.toBase58()}:${s.gift.usd}`);
      if (at >= 0) { done.splice(at, 1); continue; }
      fresh = true;
      plannedSol += 0.002;
      const ata = getAssociatedTokenAddressSync(MINT, donor.publicKey);
      const index = DRY ? g - 1 : (await programAs(org).account.campaign.fetch(c)).donationCount.toNumber();
      await run(`gift ${g} of $${s.gift.usd}${s.gift.zakat ? " (zakat)" : ""} to ${id}`, [
        createAssociatedTokenAccountIdempotentInstruction(org.publicKey, ata, donor.publicKey, MINT),
        createMintToInstruction(MINT, ata, org.publicKey, toUnits(s.gift.usd).toNumber()),
        await programAs(org).methods.donate(toUnits(s.gift.usd), s.gift.zakat ? 1 : 0)
          .accounts({ donor: donor.publicKey, campaign: c, mint: MINT, vault: vaultPda(c), donorToken: ata, donation: donationPda(c, index), tokenProgram: TOKEN_PROGRAM_ID }).instruction(),
      ], [org, donor]);
    }
  }
}
void auditor;
console.log(DRY ? `dry run: about ${plannedSol.toFixed(2)} SOL would be used, nothing was sent` : `done. org has ${((await conn.getBalance(org.publicKey)) / LAMPORTS_PER_SOL).toFixed(3)} SOL left`);
