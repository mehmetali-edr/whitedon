// Demo mode: one giver's zakat, followed end to end on Solana devnet under the new rules.
// The cast (a test charity, three signers incl. an independent one, a supplier, a delivery witness, a
// giver) are test keys derived from the org key, so the server holds no extra secret; the sandbox test
// registrar verifies them, which makes every demo campaign a TEST campaign: it never appears in the
// public lists. Each visitor's run is kept apart in the store under a random run id from their browser.
import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { BN } from "@anchor-lang/core";
import { Keypair, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction, createMintToInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { CHAIN, MINT, PROGRAM_ID, approveAccounts, fundOf, deliveryAccounts, deliveryPda, asnafTagPda, campaignPda, configPda, fromUnits, independentPda, invoicePda, receiptPda, ruleAccounts, rulesPda, supplierPda, toUnits, vaultPda, vknFrom, witnessPda, zakatLedgerPda } from "./chain";
import { buildDonateTx, KIND } from "./donateTx";
import { sampleInvoicePdf } from "./sampleInvoice";
import { auditInvoice } from "./auditor";
import { conn, executeIxs, getState, invalidate, keys, programAs, sendTx } from "./server";
// (lib/v6 is client-only, so the delivery instruction is built here)
import { store } from "./store";

export const ZSTEPS = ["open", "pay", "invoices", "decide", "deliver", "receipt"] as const;
export type ZStep = (typeof ZSTEPS)[number];
const CAST = ["charity", "field", "independent", "community", "supplier", "witness", "giver", "others"] as const;
type Cast = (typeof CAST)[number];
export type Run = {
  campaignId?: number;
  zakat?: number;
  food?: string;
  tents?: string;
  donation?: string;
  code?: string;
  paidFood?: number;
  txs: Partial<Record<ZStep, string[]>>;
  done: ZStep[];
};

const key = (c: Cast) => Keypair.fromSeed(createHash("sha256").update(`whitedon-zakat-demo|${c}|`).update(Buffer.from(keys.org.secretKey)).digest());
const A = (k: Keypair) => k.publicKey.toBase58();
export const castOf = () => Object.fromEntries(CAST.map((c) => [c, A(key(c))])) as Record<Cast, string>;
const runKey = (id: string) => `zdemo:${id}`;
export const validRun = (id: unknown): id is string => typeof id === "string" && /^[a-f0-9]{16,40}$/.test(id);
export async function readRun(id: string): Promise<Run> {
  return (await store.get<Run>(runKey(id))) ?? { txs: {}, done: [] };
}
const save = (id: string, r: Run) => store.set(runKey(id), r);
const has = async (k: PublicKey) => !!(await conn.getAccountInfo(k, "confirmed"));
const FOOD = { qty: 6, item: "Food parcel (family, 1 week)", unit: 36 };
const TENTS = { qty: 4, item: "Family tent (4-person)", unit: 980 };
const line = (l: typeof FOOD) => `${l.qty} × ${l.item} @ $${l.unit}`;

/** The cast is set up once for every run: SOL for fees and rent, and the three registry entries. */
async function castReady() {
  const k = Object.fromEntries(CAST.map((c) => [c, key(c)])) as Record<Cast, Keypair>;
  const need: [Keypair, number][] = [[k.charity, 0.05], [k.field, 0.01], [k.independent, 0.01], [k.community, 0.01], [k.supplier, 0.01], [k.witness, 0.02], [k.giver, 0.01], [k.others, 0.01]];
  const bal = await Promise.all(need.map(([x]) => conn.getBalance(x.publicKey, "confirmed")));
  const fund = new Transaction();
  need.forEach(([x, sol], i) => { if (bal[i] < sol * 0.5e9) fund.add(SystemProgram.transfer({ fromPubkey: keys.org.publicKey, toPubkey: x.publicKey, lamports: Math.round(sol * 1e9) })); });
  if (fund.instructions.length) await sendTx(fund, [keys.org]);
  const apply: Promise<unknown>[] = [];
  if (!(await has(independentPda(k.independent.publicKey))))
    apply.push(programAs(k.independent).methods.applyIndependent("Demo accountant (test role)", "Independent signer, test role", "No firm, test data", "TEST-DEMO").accounts({ wallet: k.independent.publicKey, independent: independentPda(k.independent.publicKey) }).rpc());
  if (!(await has(supplierPda(k.supplier.publicKey))))
    apply.push(programAs(k.supplier).methods.applySupplier("Demo food supplier (test role)", [...new TextEncoder().encode(vknFrom("400000001"))], "Fernoska (fictional)").accounts({ wallet: k.supplier.publicKey, supplier: supplierPda(k.supplier.publicKey) }).rpc());
  if (!(await has(witnessPda(k.witness.publicKey))))
    apply.push(programAs(k.witness).methods.applyWitness("Demo village headman (test role)", "Fernoska distribution point", "Fernoska (fictional)").accounts({ wallet: k.witness.publicKey, witness: witnessPda(k.witness.publicKey) }).rpc());
  if (apply.length) {
    await Promise.all(apply);
    const desk = keys.sandboxDesk, v = new Transaction();
    for (const [kind, entry] of [[0, independentPda(k.independent.publicKey)], [1, supplierPda(k.supplier.publicKey)], [2, witnessPda(k.witness.publicKey)]] as [number, PublicKey][])
      v.add(await programAs(desk).methods.verifyEntry(kind, true).accounts({ desk: desk.publicKey, config: configPda(), entry }).instruction());
    await sendTx(v, [keys.org, desk]);
  }
  return k;
}

const pdf = (no: string, l: typeof FOOD, supplier: string, id: number) =>
  sampleInvoicePdf({ no, date: new Date().toISOString().slice(0, 10), supplier: "Demo food supplier (test role)", supplierWallet: supplier, buyer: "Fernoska Zakat Fund (demo charity)", campaign: `Zakat demo ${id}`, line: l } as never);

export async function runZStep(id: string, step: ZStep, b: { zakat?: unknown } = {}) {
  const r = await readRun(id);
  const need = (ok: unknown, what: string) => { if (!ok) throw new Error(`Do the "${what}" step first.`); };
  const k = await castReady();

  if (step === "open") {
    // a zakat campaign (disaster relief) on the new rules: 2 of 3 signers, the independent one must approve
    const cid = 4_000_000_000 + Math.floor(Math.random() * 1e8);
    const camp = campaignPda(cid);
    const t1 = await sendTx(new Transaction().add(
      await programAs(k.charity).methods.createCampaign(new BN(cid), 0, true, toUnits(1000), "Zakat demo: food for flood families", [k.field, k.independent, k.community].map((x) => x.publicKey), 2, new PublicKey(CHAIN.auditor))
        .accounts({ authority: k.charity.publicKey, mint: MINT, tokenProgram: TOKEN_PROGRAM_ID }).instruction(),
    ), [k.charity]);
    const t2 = await sendTx(new Transaction().add(
      await programAs(k.charity).methods.adoptRules().accounts({ authority: k.charity.publicKey, campaign: camp, independent: independentPda(k.independent.publicKey), rules: rulesPda(camp), systemProgram: SystemProgram.programId }).instruction(),
      await programAs(k.independent).methods.acceptSeat().accounts({ independent: k.independent.publicKey, campaign: camp, rules: rulesPda(camp) }).instruction(),
      await programAs(k.charity).methods.initZakatLedger().accounts({ payer: k.charity.publicKey, campaign: camp, ledger: zakatLedgerPda(camp), systemProgram: SystemProgram.programId }).instruction(),
    ), [k.charity, k.independent]);
    // other givers came before you: $1,500 of zakat and $2,500 of general gifts (sadaqah)
    const ata = getAssociatedTokenAddressSync(MINT, k.others.publicKey);
    await sendTx(new Transaction().add(
      createAssociatedTokenAccountIdempotentInstruction(keys.org.publicKey, ata, k.others.publicKey, MINT),
      createMintToInstruction(MINT, ata, keys.org.publicKey, toUnits(4000).toNumber()),
    ), [keys.org]);
    const t3 = await sendTx(await buildDonateTx(conn, k.others.publicKey, [{ campaignId: cid, amount: 1500 }], KIND.zakat), [k.others]);
    const t4 = await sendTx(await buildDonateTx(conn, k.others.publicKey, [{ campaignId: cid, amount: 2500 }], KIND.gift), [k.others]);
    await save(id, { campaignId: cid, txs: { open: [t1, t2, t3, t4] }, done: ["open"] });
    return { text: "A test charity opened a zakat campaign for flood families: three signers, one of them an independent accountant whose approval every payout needs, and a zakat ledger that keeps zakat apart from other gifts. Earlier givers already put in $1,500 of zakat and $2,500 of general gifts.", txs: [t1, t2, t3, t4] };
  }

  need(r.campaignId, "open");
  const cid = r.campaignId!, camp = campaignPda(cid);

  if (step === "pay") {
    // the giver's zakat, in test dollars, marked as zakat on chain (kind 1), one signature
    const usd = Math.min(5000, Math.max(1, Math.round(Number(b.zakat) * 100) / 100 || 300));
    const ata = getAssociatedTokenAddressSync(MINT, k.giver.publicKey);
    await sendTx(new Transaction().add(
      createAssociatedTokenAccountIdempotentInstruction(keys.org.publicKey, ata, k.giver.publicKey, MINT),
      createMintToInstruction(MINT, ata, keys.org.publicKey, toUnits(usd).toNumber()),
    ), [keys.org]);
    const tx = await buildDonateTx(conn, k.giver.publicKey, [{ campaignId: cid, amount: usd }], KIND.zakat);
    const sig = await sendTx(tx, [k.giver]);
    const c = await programAs(keys.org).account.campaign.fetch(camp);
    const donation = PublicKey.findProgramAddressSync([Buffer.from("donation"), camp.toBuffer(), new BN(c.donationCount.toNumber() - 1).toArrayLike(Buffer, "le", 8)], PROGRAM_ID)[0].toBase58();
    await save(id, { ...r, zakat: usd, donation, txs: { ...r.txs, pay: [sig] }, done: [...r.done, "pay"] });
    return { text: `The giver paid $${usd.toFixed(2)} of zakat in one signature. It went into the campaign's vault, which only the program controls (no person's wallet), and it is marked as zakat on Solana.`, txs: [sig], vault: fromUnits(c.raised), zakatIn: fromUnits(c.zakatRaised) };
  }

  if (step === "invoices") {
    need(r.zakat, "pay");
    const txs: string[] = [];
    const out: Record<string, string> = {};
    for (const [name, l, asnaf] of [["food", FOOD, 2], ["tents", TENTS, 0]] as const) {
      const bytes = pdf(`DEMO-${name}-${cid}`, l, A(k.supplier), cid);
      const hash = createHash("sha256").update(bytes).digest();
      const inv = invoicePda(camp, hash);
      const tx = new Transaction().add(
        await programAs(k.charity).methods.submitInvoice([...hash], toUnits(l.qty * l.unit), k.supplier.publicKey, line(l), `sha256:${hash.toString("hex")}`)
          .accounts({ authority: k.charity.publicKey, campaign: camp, invoice: inv }).remainingAccounts(ruleAccounts(camp, k.supplier.publicKey, A(k.independent))).instruction(),
      );
      // the food parcels serve the needy (Masakin): tagged BEFORE any approval, so zakat may pay them
      if (asnaf) tx.add(await programAs(k.charity).methods.tagAsnaf(asnaf).accounts({ authority: k.charity.publicKey, campaign: camp, invoice: inv, tag: asnafTagPda(inv) }).instruction());
      txs.push(await sendTx(tx, [k.charity]));
      out[name] = inv.toBase58();
    }
    invalidate();
    const state = await getState(0);
    const notes = [];
    for (const pda of [out.food, out.tents]) {
      const inv = state.invoices.find((i) => i.pda === pda);
      if (inv && !inv.audited) notes.push(await auditInvoice(inv, state));
    }
    const [nf, nt] = notes; const held = nt?.hold ? nt : undefined;
    await save(id, { ...r, food: out.food, tents: out.tents, txs: { ...r.txs, invoices: [...txs, ...notes.map((n) => n.tx!).filter(Boolean)] }, done: [...r.done, "invoices"] });
    return {
      text: `The charity posted two invoices from the verified supplier: ${line(FOOD)} ($${FOOD.qty * FOOD.unit}), tagged Masakin (the needy), and ${line(TENTS)} ($${TENTS.qty * TENTS.unit}). The AI Auditor rated the food parcels risk ${nf?.score ?? "?"}/100${nf?.hold ? " (held)" : " (fair)"} and ${held ? `held the tents, risk ${held.score}/100: ${held.verdict}` : `the tents risk ${nt?.score ?? "?"}/100`}`,
      txs,
    };
  }

  if (step === "decide") {
    need(r.food && r.tents, "invoices");
    const state = await getState(0);
    const c = state.campaigns.find((x) => x.id === cid)!;
    const food = state.invoices.find((i) => i.pda === r.food)!;
    const ap = (s: Keypair) => { const a = approveAccounts(camp, new PublicKey(r.food!), s.publicKey); return programAs(s).methods.approveSigned().accounts(a.accounts).remainingAccounts(a.rest).instruction(); };
    const veto = await sendTx(new Transaction().add(await programAs(k.community).methods.veto().accounts({ signer: k.community.publicKey, campaign: camp, invoice: new PublicKey(r.tents!) }).instruction()), [k.community]);
    const a1 = await sendTx(new Transaction().add(await ap(k.field)), [k.field]);
    // if the AI Auditor held the food parcels too, every signer must agree: the community signer approves as well
    if (food.aiHeld) await sendTx(new Transaction().add(await ap(k.community)), [k.community]);
    const pay = await sendTx(new Transaction().add(await ap(k.independent), ...(await executeIxs(c, food, k.independent.publicKey))), [k.independent]);
    const l = await programAs(keys.org).account.zakatLedger.fetch(zakatLedgerPda(camp));
    const cc = await programAs(keys.org).account.campaign.fetch(camp);
    const paidFood = FOOD.qty * FOOD.unit;
    invalidate();
    await save(id, { ...r, paidFood, txs: { ...r.txs, decide: [veto, a1, pay] }, done: [...r.done, "decide"] });
    return {
      text: `The community signer refused the overpriced tents: that money stays in the vault. The field signer and the independent accountant approved the food parcels, and the program paid $${paidFood} straight to the verified supplier's wallet. The zakat ledger now shows $${fromUnits(l.zakatSpent)} of zakat spent; $${(fromUnits(cc.raised) - fromUnits(cc.spent)).toFixed(2)} is still in the vault.`,
      txs: [veto, a1, pay],
    };
  }

  if (step === "deliver") {
    need(r.paidFood, "decide");
    const state = await getState(0);
    const food = state.invoices.find((i) => i.pda === r.food)!;
    const photo = new Uint8Array(createHash("sha256").update(`demo-photo|${cid}`).digest());
    const t1 = await sendTx(new Transaction().add(await programAs(k.witness).methods.confirmDelivery([...photo], FOOD.qty, 0).accounts({ witness: k.witness.publicKey, witnessReg: witnessPda(k.witness.publicKey), invoice: new PublicKey(food.pda), delivery: deliveryPda(new PublicKey(food.pda), k.witness.publicKey), systemProgram: SystemProgram.programId }).remainingAccounts(deliveryAccounts(camp, A(k.independent))).instruction()), [k.witness]);
    // the witness hands a family a one-time code; only its fingerprint goes on chain
    const A32 = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const raw = Array.from(randomBytes(8), (x) => A32[x % A32.length]).join("");
    const code = `WD-${raw.slice(0, 4)}-${raw.slice(4)}`;
    const inv = new PublicKey(r.food!);
    const proof = createHash("sha256").update(code).digest();
    const t2 = await sendTx(new Transaction().add(
      await programAs(k.witness).methods.issueReceiptCode([...proof], 2).accounts({ witness: k.witness.publicKey, witnessReg: witnessPda(k.witness.publicKey), campaign: camp, invoice: inv, receipt: receiptPda(inv, proof) })
        .remainingAccounts([rulesPda(camp), independentPda(k.independent.publicKey), asnafTagPda(inv)].map((pubkey) => ({ pubkey, isSigner: false, isWritable: false }))).instruction(),
    ), [k.witness]);
    await save(id, { ...r, code, txs: { ...r.txs, deliver: [t1, t2] }, done: [...r.done, "deliver"] });
    return { text: `The village headman (a verified delivery witness) confirmed in their own wallet that the ${FOOD.qty} food parcels arrived, with a photo's fingerprint, and gave a family a one-time code: ${code}. The family types it in to say "I received it", without a wallet or a name.`, txs: [t1, t2], code };
  }

  // receipt: the family redeems the code (WhiteDon pays the fee), then the giver's receipt
  need(r.code, "deliver");
  const inv = new PublicKey(r.food!);
  const receipt = receiptPda(inv, createHash("sha256").update(r.code!).digest());
  const rc = await programAs(keys.org).account.receipt.fetchNullable(receipt);
  const txs: string[] = [];
  if (rc && !rc.confirmed) txs.push(await sendTx(new Transaction().add(await programAs(keys.org).methods.redeemReceiptCode(Buffer.from(r.code!)).accounts({ payer: keys.org.publicKey, receipt }).instruction()), [keys.org]));
  invalidate();
  await save(id, { ...r, txs: { ...r.txs, receipt: txs }, done: [...r.done, "receipt"] });
  return { text: "The family confirmed with the code. The giver's receipt now shows the whole path: zakat paid, the invoice it bought, the independent approval, the delivery and the family's confirmation.", txs, donation: r.donation };
}

/** What the giver's receipt shows, read back from Solana. */
export async function receiptView(id: string) {
  const r = await readRun(id);
  if (!r.campaignId) return null;
  const s = await getState(0);
  const c = s.campaigns.find((x) => x.id === r.campaignId);
  const food = s.invoices.find((i) => i.pda === r.food);
  const tents = s.invoices.find((i) => i.pda === r.tents);
  return {
    zakat: r.zakat ?? 0,
    vault: c ? fundOf(c).vault : 0,
    zakatSpent: c?.zakatSpent ?? 0,
    food: food && { pda: food.pda, description: food.description, amount: food.amount, status: food.status, asnaf: food.asnaf, approvedBy: food.approvedBy?.length ?? 0, receipts: (food.receipts ?? []).filter((x) => x.confirmed && x.byCode).length },
    tents: tents && { description: tents.description, amount: tents.amount, status: tents.status, held: tents.aiHeld },
    donation: r.donation,
  };
}

export const castLabels: Record<Cast, string> = {
  others: "Earlier givers", charity: "Charity (test)", field: "Field signer", independent: "Independent accountant", community: "Community signer",
  supplier: "Verified supplier", witness: "Delivery witness", giver: "Giver",
};
export { vaultPda };
