// A verified charity runs ZAKAT from its own wallet, end to end on devnet, with throwaway keys (program v9):
// zakat + general gifts, an asnaf-tagged invoice that also opens the zakat ledger (one charity signature),
// approvals recorded per signer, payout from the zakat, a second invoice approved before its audit and
// completed by the safe payout route, the witness's delivery, the recipient's one-time code, the charity's
// eligibility review and a dispute, and the zakat books. LOCAL server only (the org record goes in the file store).
// Run next start -p 3201 first (built with the program's NEXT_PUBLIC_PROGRAM_ID), then:
//   npx tsx --conditions=react-server --env-file=.env.local scripts/charity-zakat-e2e.mts
import fs from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { BN } from "@anchor-lang/core";
import { TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction, createMintToInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { Keypair, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import { CHAIN, MINT, PROGRAM_ID, asnafTagPda, campaignPda, configPda, independentPda, rulesPda, supplierPda, toUnits, vknFrom, witnessPda, zakatLedgerPda } from "../lib/chain";
import { buildDonateTx, KIND } from "../lib/donateTx";
import { sampleInvoicePdf } from "../lib/sampleInvoice";
import { conn, getState, keys, programAs, sendTx } from "../lib/server";
import { confirmDeliveryIx } from "../lib/v6";
import { campaignReport, workList, zakatCsv } from "../lib/zakatReport";
import { signInAs } from "./signin.mts";

const BASE = "http://localhost:3201";
if (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL) throw new Error("This script needs the local file store.");
console.log("program", PROGRAM_ID.toBase58());
const ok = (c: unknown, m: string) => { if (!c) throw new Error("FAIL: " + m); console.log("ok  " + m); };
const [org, s0, s2, ind, sup, wit, donor] = Array.from({ length: 7 }, () => Keypair.generate());
const A = (k: Keypair) => k.publicKey.toBase58();
const call = async (path: string, body: unknown, cookie = "") => {
  const r = await fetch(BASE + path, { method: "POST", headers: cookie ? { cookie } : {}, body: body instanceof FormData ? body : JSON.stringify(body) });
  return { status: r.status, ...(await r.json()) };
};
const own = async (tx: Transaction, ...ks: Keypair[]) => {
  tx.feePayer ??= ks[0].publicKey;
  tx.recentBlockhash ??= (await conn.getLatestBlockhash("confirmed")).blockhash;
  tx.partialSign(...ks);
  const sig = await conn.sendRawTransaction(tx.serialize());
  const r = await conn.confirmTransaction(sig, "confirmed");
  if (r.value.err) throw new Error(JSON.stringify(r.value.err));
  return sig;
};
const b64 = (t: string) => Transaction.from(Buffer.from(t, "base64"));
const form = (o: Record<string, string>, bytes: Uint8Array, name: string, type: string) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.append(k, v); f.append("file", new File([bytes as BlobPart], name, { type })); return f; };

const NAME = `Throwaway zakat charity ${A(org).slice(0, 4)}`, F = ".data/store/orgs.json";
const before = fs.existsSync(F) ? fs.readFileSync(F, "utf8") : null;
const id = 2_000_000_000 + Math.floor(Math.random() * 1e9), camp = campaignPda(id);
const pdf = (no: string, qty: number, unit: number) => sampleInvoicePdf({ no, date: new Date().toISOString().slice(0, 10), supplier: "Test supplier (test role)", supplierWallet: A(sup), buyer: NAME, campaign: `Zakat test ${id}`, line: { qty, item: "Hygiene kit", unit }, run: A(org) } as never);
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const p = programAs(keys.org);
try {
  // ---- set-up: a scholarship campaign (zakat category) run from the charity's own wallet, on the new rules
  const fund = new Transaction();
  for (const [k, sol] of [[org, 0.04], [s0, 0.006], [s2, 0.006], [ind, 0.012], [sup, 0.01], [wit, 0.02], [donor, 0.01]] as [Keypair, number][]) fund.add(SystemProgram.transfer({ fromPubkey: keys.org.publicKey, toPubkey: k.publicKey, lamports: Math.round(sol * 1e9) }));
  await sendTx(fund, [keys.org]);
  const ata = getAssociatedTokenAddressSync(MINT, donor.publicKey);
  await Promise.all([
    sendTx(new Transaction().add(createAssociatedTokenAccountIdempotentInstruction(keys.org.publicKey, ata, donor.publicKey, MINT), createMintToInstruction(MINT, ata, keys.org.publicKey, toUnits(300).toNumber())), [keys.org]),
    programAs(ind).methods.applyIndependent(`Test accountant ${A(ind).slice(0, 4)}`, "Independent signer, test role", "No firm, test data", "TEST-0002").accounts({ wallet: ind.publicKey, independent: independentPda(ind.publicKey) }).rpc(),
    programAs(sup).methods.applySupplier(`Test supplier ${A(sup).slice(0, 4)}`, [...new TextEncoder().encode(vknFrom(String(100000000 + Math.floor(Math.random() * 899999999))))], "Kestovar (fictional)").accounts({ wallet: sup.publicKey, supplier: supplierPda(sup.publicKey) }).rpc(),
    programAs(wit).methods.applyWitness(`Test headman ${A(wit).slice(0, 4)}`, "Test distribution point", "Kestovar (fictional)").accounts({ wallet: wit.publicKey, witness: witnessPda(wit.publicKey) }).rpc(),
    own(new Transaction().add(
      await programAs(org).methods.createCampaign(new BN(id), 5, false, toUnits(500), `Zakat test ${A(org).slice(0, 4)}: student kits`, [s0, ind, s2].map((k) => k.publicKey), 2, new PublicKey(CHAIN.auditor)).accounts({ authority: org.publicKey, mint: MINT, tokenProgram: TOKEN_PROGRAM_ID }).instruction()), org),
  ]);
  const desk = keys.sandboxDesk, v = new Transaction();
  for (const [kind, entry] of [[0, independentPda(ind.publicKey)], [1, supplierPda(sup.publicKey)], [2, witnessPda(wit.publicKey)]] as [number, PublicKey][]) v.add(await programAs(desk).methods.verifyEntry(kind, true).accounts({ desk: desk.publicKey, config: configPda(), entry }).instruction());
  await sendTx(v, [keys.org, desk]);
  await programAs(org).methods.adoptRules().accounts({ authority: org.publicKey, campaign: camp, independent: independentPda(ind.publicKey), rules: rulesPda(camp), systemProgram: SystemProgram.programId }).rpc();
  await programAs(ind).methods.acceptSeat().accounts({ independent: ind.publicKey, campaign: camp, rules: rulesPda(camp) }).rpc();
  fs.writeFileSync(F, JSON.stringify({ ...(before ? JSON.parse(before) : {}), [NAME]: { name: NAME, wallet: A(org), licenseNo: "TEST-0", authority: "Local test only", status: "verified", appliedAt: 1, applyTx: "local", signedWith: "wallet" } }));
  const me = await signInAs(BASE, org);
  const rec = await call("/api/campaign-agent", { action: "record", id, words: { location: "Kestovar (fictional)", blurb: "A zakat test campaign run by a throwaway key." } }, me.cookie);
  ok(rec.meta?.org === NAME, `campaign ${id} recorded ${rec.error ?? ""}`);

  // ---- gifts: $200 zakat and $100 general from the same donor, signed in the donor's wallet
  await own(await buildDonateTx(conn, donor.publicKey, [{ campaignId: id, amount: 200 }], KIND.zakat), donor);
  await own(await buildDonateTx(conn, donor.publicKey, [{ campaignId: id, amount: 100 }], KIND.gift), donor);
  let c = await p.account.campaign.fetch(camp);
  ok(c.raised.toNumber() === 300e6 && c.zakatRaised.toNumber() === 200e6, "vault: $300, of which $200 zakat");
  ok(!(await conn.getAccountInfo(zakatLedgerPda(camp))), "no zakat ledger yet");

  // ---- the invoice, tagged with an asnaf: one charity signature posts it, opens the ledger and tags it
  const P = "/api/charity-invoice";
  const post = async (bytes: Uint8Array, b: object, no: string) => {
    const j = await call(P, { action: "build", campaign: id, payee: A(sup), item: "Hygiene kit", unit: 18, sha256: sha(bytes), ...b }, me.cookie);
    if (!j.transaction) throw new Error("build: " + j.error);
    const tx = b64(j.transaction);
    ok(tx.signatures.length === 1 && tx.signatures[0].publicKey.equals(org.publicKey), "unsigned transaction, only the charity's signature is asked for");
    await own(tx, org);
    return { pda: j.invoice as string, send: () => call(P, form({ invoice: j.invoice, invoiceNo: no }, bytes, "invoice.pdf", "application/pdf"), me.cookie) };
  };
  const bad = await call(P, { action: "build", campaign: id, payee: A(sup), qty: 1, item: "Hygiene kit", unit: 18, sha256: sha(randomBytes(9)), asnaf: 9 }, me.cookie);
  ok(bad.status === 400, "asnaf 9 is refused");
  const f1 = pdf("Z1-" + id, 6, 18);
  const i1 = await post(f1, { qty: 6, asnaf: 1 }, "Z1-" + id);
  ok(!!(await conn.getAccountInfo(zakatLedgerPda(camp))), "the ledger was opened in the charity's own transaction");
  ok((await p.account.asnafTag.fetch(asnafTagPda(new PublicKey(i1.pda)))).asnaf === 1, "the invoice is tagged Fuqara (the charity's own assessment)");
  const r1 = await i1.send();
  ok(r1.note, `file matched; AI Auditor risk ${r1.note?.score} (${r1.note?.mode})`);

  // ---- approvals, recorded per signer; the independent signer's approval pays it from the zakat
  const act = async (k: Keypair, pda: string, action = "approve") => {
    const j = await call("/api/sign", { invoice: pda, signer: A(k), action });
    if (!j.transaction) return j;
    return { ...j, sig: await own(b64(j.transaction), k) };
  };
  await act(s0, i1.pda);
  const last = await act(ind, i1.pda);
  const inv = async (pda: string) => (await getState(0)).invoices.find((i) => i.pda === pda)!;
  let x = await inv(i1.pda);
  ok(last.paid && x.status === "paid", "two approvals incl. the independent signer: paid in the same signature");
  ok(x.approvedBy?.map((a) => a.signer).sort().join() === [A(s0), A(ind)].sort().join(), "the approvals name their signers: " + x.approvedBy?.map((a) => a.signer.slice(0, 4)).join(", "));
  ok((await p.account.zakatLedger.fetch(zakatLedgerPda(camp))).zakatSpent.toNumber() === 108e6, "the ledger records $108 of zakat spent");

  // ---- a second tagged invoice approved BEFORE its audit: not paid; after the audit, the safe payout route pays it
  const f2 = pdf("Z2-" + id, 2, 18);
  const i2 = await post(f2, { qty: 2, asnaf: 2 }, "Z2-" + id);
  await act(s0, i2.pda);
  const pre = await act(ind, i2.pda);
  ok(!pre.paid && (await inv(i2.pda)).status === "pending", "approved before the audit: not paid");
  // the program itself (v9.1) refuses a tag once there is an approval, even signed by the charity directly
  const f9 = pdf("Z9-" + id, 1, 18);
  const i9 = await post(f9, { qty: 1 }, "Z9-" + id);
  await act(s0, i9.pda);
  const i9k = new PublicKey(i9.pda);
  const late = await programAs(org).methods.tagAsnaf(1).accounts({ authority: org.publicKey, campaign: camp, invoice: i9k, tag: asnafTagPda(i9k) }).rpc().then(() => "accepted", (e) => String(e).match(/Error Code: (\w+)/)?.[1] ?? String(e));
  ok(late === "TagAfterApproval", "on chain: no tag after an approval: " + late);
  ok((await call("/api/payout", { invoice: i2.pda })).status === 400, "the payout route refuses before the audit");
  await i2.send();
  const po = await call("/api/payout", { invoice: i2.pda });
  ok(po.ok && (await inv(i2.pda)).status === "paid", "after the audit, “Complete the payout” paid it " + (po.error ?? po.sig ?? ""));
  ok((await p.account.zakatLedger.fetch(zakatLedgerPda(camp))).zakatSpent.toNumber() === 144e6, "zakat spent $144 of $200");

  // ---- an invoice posted WITHOUT a tag, tagged afterwards from the charity's wallet (the zakat ledger already exists)
  const f3 = pdf("Z3-" + id, 1, 18);
  const i3 = await post(f3, { qty: 1 }, "Z3-" + id);
  ok(!(await conn.getAccountInfo(asnafTagPda(new PublicKey(i3.pda)))), "posted untagged");
  ok((await call(P, { action: "tag", invoice: i3.pda, asnaf: 4 })).status === 401, "tagging needs the charity's sign-in");
  const tg = await call(P, { action: "tag", invoice: i3.pda, asnaf: 4 }, me.cookie);
  ok(!!tg.transaction, "tag transaction built " + (tg.error ?? ""));
  const ttx = b64(tg.transaction);
  ok(ttx.signatures.length === 1 && ttx.signatures[0].publicKey.equals(org.publicKey), "only the charity's signature is asked for");
  await own(ttx, org);
  ok((await p.account.asnafTag.fetch(asnafTagPda(new PublicKey(i3.pda)))).asnaf === 4, "the invoice already on Solana is now tagged (Muallafat)");
  await new Promise((r) => setTimeout(r, 2500));
  const again = await call(P, { action: "tag", invoice: i3.pda, asnaf: 1 }, me.cookie);
  ok(again.status === 400, "a second tag is refused: " + again.error);
  const paidTag = await call(P, { action: "tag", invoice: i1.pda, asnaf: 2 }, me.cookie);
  ok(paidTag.status === 400, "a paid invoice cannot be tagged: " + paidTag.error);

  // ---- delivery by the witness (partial), and the recipient's one-time code
  x = await inv(i1.pda);
  await own(new Transaction().add(await confirmDeliveryIx(conn, wit.publicKey, x, new Uint8Array(createHash("sha256").update(randomBytes(64)).digest()), 4, "partial", A(ind))), wit);
  const code = "WD-" + randomBytes(4).toString("hex").toUpperCase().slice(0, 4) + "-" + randomBytes(4).toString("hex").toUpperCase().slice(0, 4);
  const proof = createHash("sha256").update(code).digest();
  const invk = new PublicKey(i1.pda);
  const receipt = PublicKey.findProgramAddressSync([Buffer.from("receipt"), invk.toBuffer(), proof], PROGRAM_ID)[0];
  const wrong = await programAs(wit).methods.issueReceiptCode([...proof], 2).accounts({ witness: wit.publicKey, witnessReg: witnessPda(wit.publicKey), campaign: camp, invoice: invk, receipt })
    .remainingAccounts([rulesPda(camp), independentPda(ind.publicKey), asnafTagPda(invk)].map((pubkey) => ({ pubkey, isSigner: false, isWritable: false }))).rpc().then(() => "accepted", (e) => String(e).match(/Error Code: (\w+)/)?.[1] ?? String(e));
  ok(wrong === "AsnafMismatch", "a receipt for another asnaf than the tag is refused: " + wrong);
  await programAs(wit).methods.issueReceiptCode([...proof], 1).accounts({ witness: wit.publicKey, witnessReg: witnessPda(wit.publicKey), campaign: camp, invoice: invk, receipt })
    .remainingAccounts([rulesPda(camp), independentPda(ind.publicKey), asnafTagPda(invk)].map((pubkey) => ({ pubkey, isSigner: false, isWritable: false }))).rpc();
  const red = await call("/api/receipt", { invoice: i1.pda, code });
  ok(red.ok, "the recipient confirmed with the code, no wallet and no name " + (red.error ?? ""));

  // ---- the charity's eligibility review and a dispute, then the books
  ok((await call("/api/zakat-review", { kind: "review", campaign: id, asnaf: [1, 2], method: "in-kind goods", policy: "Test policy v1", reviewer: NAME })).status === 401, "a review needs the charity's sign-in");
  const rv = await call("/api/zakat-review", { kind: "review", campaign: id, asnaf: [1, 2], method: "in-kind goods", policy: "Test policy v1", reviewer: NAME }, me.cookie);
  ok(rv.id && !rv.expert, "review recorded by the charity's wallet, no scholar named");
  const dp = await call("/api/zakat-review", { kind: "dispute", campaign: id, invoice: i1.pda, raisedBy: "recipient", reason: "Two kits missing" }, me.cookie);
  ok(dp.id, "dispute recorded");
  await new Promise((r) => setTimeout(r, 4000));
  const st = await getState(0), book = await fetch(BASE + "/api/zakat-review").then((r) => r.json());
  const cv = st.campaigns.find((q) => q.id === id)!;
  const rep = campaignReport(cv, st.invoices, book.reviews, book.disputes);
  ok(rep.collected === 200 && rep.distributed === 144 && rep.left === 56, `books: collected ${rep.collected}, paid ${rep.distributed}, left ${rep.left}`);
  const fu = rep.asnaf.find((a) => a.asnaf === 1)!;
  ok(fu.allocated === 108 && fu.paid === 108 && fu.delivered === 18 && fu.confirmedUnits === 1 && fu.units === 6 && fu.short === 108 && fu.disputes === 1, "Fuqara: allocated, paid, 1/6 kits confirmed by code ($18), short and disputed shown apart");
  ok(rep.expertMissing, "the missing expert review is shown");
  const work = workList([cv], st.invoices, book.reviews, book.disputes).map((w) => w.what);
  ok(["Expert review", "Short delivery", "Dispute", "Delivery"].every((k) => work.includes(k)), "work list: " + [...new Set(work)].join(", "));
  const csv = zakatCsv(st, [id], () => "Zakat test");
  ok(csv.includes(i1.pda) && !csv.includes(A(wit)) && !csv.includes(A(donor)), "CSV has the Solana references and no wallet of a person");
  const page = await fetch(BASE + "/org/zakat");
  ok(page.ok, "/org/zakat serves");
  console.log("all passed; campaign", id);
} finally {
  if (before === null) fs.rmSync(F, { force: true }); else fs.writeFileSync(F, before);
}
process.exit(0);
