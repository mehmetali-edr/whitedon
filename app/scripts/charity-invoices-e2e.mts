// A charity runs its own campaign from its own wallet, end to end on devnet, with throwaway keys:
// gift, invoice with a real file, AI Auditor, approvals, payout, delivery, withdrawal, veto, and what must be refused.
// LOCAL server only (a made-up approval goes into the local file store). The independent signer, the
// supplier and the witness are sandbox-registrar test entries; the real desk key is never used.
// The campaign holds tUSD, because Circle's test USDC cannot be minted from a script.
// Run next start -p 3201 first, then: npx tsx --conditions=react-server --env-file=.env.local scripts/charity-invoices-e2e.mts
import fs from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { BN } from "@anchor-lang/core";
import { TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction, createMintToInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { Keypair, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import { CHAIN, MINT, campaignPda, configPda, independentPda, rulesPda, supplierPda, toUnits, vknFrom, witnessPda } from "../lib/chain";
import { memoIx } from "../lib/memo";
import { sampleInvoicePdf } from "../lib/sampleInvoice";
import { conn, executeIxs, getState, keys, programAs, sendTx } from "../lib/server";
import { confirmDeliveryIx } from "../lib/v6";
import { signInAs } from "./signin.mts";

const BASE = "http://localhost:3201";
if (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL) throw new Error("This script needs the local file store.");
const ok = (c: unknown, m: string) => { if (!c) throw new Error("FAIL: " + m); console.log("ok  " + m); };
const [org, s0, s2, ind, sup, wit, donor, stranger] = Array.from({ length: 8 }, () => Keypair.generate());
const A = (k: Keypair) => k.publicKey.toBase58();
const call = async (path: string, body: unknown, cookie = "") => {
  const r = await fetch(BASE + path, { method: "POST", headers: cookie ? { cookie } : {}, body: body instanceof FormData ? body : JSON.stringify(body) });
  return { status: r.status, ...(await r.json()) };
};
const own = async (tx: Transaction, k: Keypair) => {
  tx.feePayer ??= k.publicKey;
  tx.recentBlockhash ??= (await conn.getLatestBlockhash("confirmed")).blockhash;
  tx.partialSign(k);
  const sig = await conn.sendRawTransaction(tx.serialize());
  const r = await conn.confirmTransaction(sig, "confirmed");
  if (r.value.err) throw new Error(JSON.stringify(r.value.err));
  return sig;
};
const b64 = (t: string) => Transaction.from(Buffer.from(t, "base64"));
const form = (o: Record<string, string>, bytes: Uint8Array, name: string, type: string) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.append(k, v); f.append("file", new File([bytes as BlobPart], name, { type })); return f; };

const NAME = `Throwaway test organization ${A(org).slice(0, 4)}`, F = ".data/store/orgs.json";
const before = fs.existsSync(F) ? fs.readFileSync(F, "utf8") : null;
const id = 2_000_000_000 + Math.floor(Math.random() * 1e9), camp = campaignPda(id);
const pdf = (no: string, qty: number, unit: number) => sampleInvoicePdf({ no, date: new Date().toISOString().slice(0, 10), supplier: "Test supplier (test role)", supplierWallet: A(sup), buyer: NAME, campaign: `Test run ${id}`, line: { qty, item: "Hygiene kit", unit }, run: A(org) } as never);
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
try {
  // ---- set-up
  const fund = new Transaction();
  for (const [k, sol] of [[org, 0.035], [s0, 0.006], [s2, 0.006], [ind, 0.012], [sup, 0.01], [wit, 0.012], [donor, 0.006], [stranger, 0.003]] as [Keypair, number][]) fund.add(SystemProgram.transfer({ fromPubkey: keys.org.publicKey, toPubkey: k.publicKey, lamports: Math.round(sol * 1e9) }));
  await sendTx(fund, [keys.org]);
  const ata = getAssociatedTokenAddressSync(MINT, donor.publicKey);
  await Promise.all([
    sendTx(new Transaction().add(createAssociatedTokenAccountIdempotentInstruction(keys.org.publicKey, ata, donor.publicKey, MINT), createMintToInstruction(MINT, ata, keys.org.publicKey, toUnits(300).toNumber())), [keys.org]),
    programAs(ind).methods.applyIndependent(`Test accountant ${A(ind).slice(0, 4)}`, "Independent signer, test role", "No firm, test data", "TEST-0002").accounts({ wallet: ind.publicKey, independent: independentPda(ind.publicKey) }).rpc(),
    programAs(sup).methods.applySupplier(`Test supplier ${A(sup).slice(0, 4)}`, [...new TextEncoder().encode(vknFrom(String(100000000 + Math.floor(Math.random() * 899999999))))], "Kestovar (fictional)").accounts({ wallet: sup.publicKey, supplier: supplierPda(sup.publicKey) }).rpc(),
    programAs(wit).methods.applyWitness(`Test headman ${A(wit).slice(0, 4)}`, "Test distribution point", "Kestovar (fictional)").accounts({ wallet: wit.publicKey, witness: witnessPda(wit.publicKey) }).rpc(),
    own(new Transaction().add(
      await programAs(org).methods.createCampaign(new BN(id), 0, false, toUnits(500), `Test run ${A(org).slice(0, 4)}: hygiene kits`, [s0, ind, s2].map((k) => k.publicKey), 2, new PublicKey(CHAIN.auditor)).accounts({ authority: org.publicKey, mint: MINT, tokenProgram: TOKEN_PROGRAM_ID }).instruction()), org),
  ]);
  const desk = keys.sandboxDesk, v = new Transaction();
  for (const [kind, entry] of [[0, independentPda(ind.publicKey)], [2, witnessPda(wit.publicKey)]] as [number, PublicKey][]) v.add(await programAs(desk).methods.verifyEntry(kind, true).accounts({ desk: desk.publicKey, config: configPda(), entry }).instruction());
  await sendTx(v, [keys.org, desk]);
  await programAs(org).methods.adoptRules().accounts({ authority: org.publicKey, campaign: camp, independent: independentPda(ind.publicKey), rules: rulesPda(camp), systemProgram: SystemProgram.programId }).rpc();
  fs.writeFileSync(F, JSON.stringify({ ...(before ? JSON.parse(before) : {}), [NAME]: { name: NAME, wallet: A(org), licenseNo: "TEST-0", authority: "Local test only", status: "verified", appliedAt: 1, applyTx: "local", signedWith: "wallet" } }));
  const me = await signInAs(BASE, org), other = await signInAs(BASE, stranger);
  const rec = await call("/api/campaign-agent", { action: "record", id, words: { location: "Kestovar (fictional)", blurb: "A test campaign run by a throwaway key." } }, me.cookie);
  ok(rec.meta?.org === NAME, `campaign ${id} recorded ${rec.error ?? ""}`);

  // ---- gift, through the site's own pay API
  const g = await call(`/api/pay/${rec.meta.slug}?amount=200`, { account: A(donor) });
  await own(b64(g.transaction), donor);
  ok((await programAs(org).account.campaign.fetch(camp)).raised.toNumber() === 200e6, "gift of $200 is in the vault");

  // ---- invoices that must be refused
  const file = pdf("TEST-" + id, 6, 18);
  const good = { action: "build", campaign: id, payee: A(sup), qty: 6, item: "Hygiene kit", unit: 18, sha256: sha(file) };
  const P = "/api/charity-invoice";
  ok((await call(P, good)).status === 401, "no session: refused (401)");
  ok((await call(P, good, other.cookie)).status === 403, "another wallet: refused (403)");
  let r = await call(P, good, me.cookie);
  ok(r.status === 400 && /not verified/.test(r.error), "supplier that only applied: " + r.error);
  await sendTx(new Transaction().add(await programAs(desk).methods.verifyEntry(1, true).accounts({ desk: desk.publicKey, config: configPda(), entry: supplierPda(sup.publicKey) }).instruction()), [keys.org, desk]);
  for (const [p, re] of [[{ payee: A(stranger) }, /not in the registry/], [{ payee: A(org) }, /never be paid/], [{ payee: A(s0) }, /never be paid/], [{ qty: 1.5 }, /whole number/], [{ sha256: "zz" }, /sha-256/i]] as [object, RegExp][]) {
    r = await call(P, { ...good, ...p }, me.cookie);
    ok(r.status === 400 && re.test(r.error), "refused: " + r.error);
  }
  r = await call("/api/invoice", { campaign: id, qty: 1, item: "x", unit: 1 }, me.cookie);
  ok(r.status === 400 && /own wallet/.test(r.error), "the samples' route (server key) refuses this campaign");
  r = await call("/api/orders", { action: "create", campaign: id, supplier: 0, line: { item: "Hygiene kit", unit: "piece", qty: 1, unitPrice: 1 } }, me.cookie);
  ok(r.status === 400 && /sample campaigns only/.test(r.error), "purchase orders are refused with the reason");

  // ---- the invoice, signed by the charity
  const post = async (bytes: Uint8Array, b: object, no: string) => {
    const j = await call(P, { ...good, sha256: sha(bytes), ...b }, me.cookie);
    if (!j.transaction) throw new Error("build: " + j.error);
    const tx = b64(j.transaction);
    ok(tx.signatures.length === 1 && tx.signatures[0].publicKey.equals(org.publicKey) && !tx.signatures[0].signature, "unsigned transaction, only the charity's signature is asked for");
    console.log("    tx", await own(tx, org));
    return { pda: j.invoice as string, send: (c: string, x = bytes) => call(P, form({ invoice: j.invoice, invoiceNo: no }, x, "invoice.pdf", "application/pdf"), c) };
  };
  const i1 = await post(file, {}, "TEST-" + id);
  const inv = async (pda: string) => (await getState(0)).invoices.find((i) => i.pda === pda)!;
  await call("/api/auditor", {});
  ok(!(await inv(i1.pda)).audited, "the public “Run AI Auditor” waits for the file");
  ok((await i1.send(other.cookie)).status === 403, "another wallet cannot hand in the file (403)");
  r = await i1.send(me.cookie, pdf("OTHER", 6, 18));
  ok(r.status === 400 && /not the file/.test(r.error), "a different file: " + r.error);
  r = await i1.send(me.cookie);
  let x = await inv(i1.pda);
  ok(r.note && x.audited && x.hash === sha(file), `file matched; AI Auditor risk ${x.aiScore}, held ${x.aiHeld} (${r.note?.mode}, reader ${r.note?.reader}): ${r.note?.verdict ?? r.error}`);
  ok((await call(P, good, me.cookie)).status === 400, "the same file cannot be posted twice");

  // ---- approvals
  const act = async (k: Keypair, pda: string, action = "approve") => {
    const j = await call("/api/sign", { invoice: pda, signer: A(k), action });
    if (!j.transaction) return j;
    return { ...j, sig: await own(b64(j.transaction), k) };
  };
  ok((await act(stranger, i1.pda)).status === 403, "a wallet that is not a signer cannot approve");
  await act(s0, i1.pda);
  const two = await act(s2, i1.pda);
  x = await inv(i1.pda);
  ok(!two.paid && x.status === "pending" && x.approvals.length === 2, "two approvals without the independent signer: nothing is paid");
  const st = await getState(0), c = st.campaigns.find((q) => q.id === id)!;
  const force = async () => { const t = new Transaction().add(...(await executeIxs(c, x, stranger.publicKey))); t.feePayer = stranger.publicKey; t.recentBlockhash = (await conn.getLatestBlockhash()).blockhash; return ((await conn.simulateTransaction(t, [stranger])).value.logs ?? []).join("\n").match(/Error Code: (\w+)/)?.[1]; };
  const e1 = await force();
  ok(e1 === "SeatNotAccepted", "forcing the payout before the seat is accepted: " + e1);
  await programAs(ind).methods.acceptSeat().accounts({ independent: ind.publicKey, campaign: camp, rules: rulesPda(camp) }).rpc();
  const e2 = await force();
  ok(e2 === "IndependentMustApprove", "forcing the payout without the independent signer: " + e2);
  const last = await act(ind, i1.pda);
  x = await inv(i1.pda);
  const got = (await conn.getTokenAccountBalance(getAssociatedTokenAddressSync(MINT, sup.publicKey), "confirmed")).value.uiAmount;
  ok(last.paid && x.status === "paid" && got === 108, `the independent signer approved, the program paid the supplier $${got}`);

  // ---- delivery: the charity's photo and the witness
  const photo = randomBytes(2000);
  const pf = () => form({ invoice: i1.pda, sha256: sha(photo) }, photo, "goods.jpg", "image/jpeg");
  const m = await call("/api/evidence", pf(), me.cookie);
  ok(m.memo?.includes(sha(photo)) && !m.evidence, "delivery photo: the server returns a memo to sign, and records nothing yet");
  const psig = await own(new Transaction().add(memoIx(org.publicKey, m.memo)), org);
  const signed = pf(); signed.append("sig", psig);
  r = await call("/api/evidence", signed, me.cookie);
  ok(r.evidence?.signer === A(org) && r.evidence.anchorTx === psig, "delivery photo recorded with the charity's own signature " + (r.error ?? ""));
  await own(new Transaction().add(await confirmDeliveryIx(conn, wit.publicKey, x, new Uint8Array(createHash("sha256").update(photo).digest()), 6, "ok", A(ind))), wit);
  ok((await inv(i1.pda)).deliveries?.[0]?.witness === A(wit), "the test witness confirmed the delivery in its own wallet");
  r = await call("/api/lastmile", { action: "create", refKind: "invoice", ref: i1.pda, expected: 1 }, me.cookie);
  ok(r.status === 400 && /sample campaigns only/.test(r.error), "hand-off codes are refused with the reason");

  // ---- withdraw, and a held invoice that a signer vetoes
  const i2 = await post(pdf("W-" + id, 2, 18), { qty: 2 }, "W-" + id);
  await i2.send(me.cookie);
  const reason = "Order cancelled (test)";
  const wm = await call("/api/withdraw", { invoice: i2.pda, reason }, me.cookie);
  const bad = await own(new Transaction().add(memoIx(stranger.publicKey, wm.memo)), stranger);
  r = await call("/api/withdraw", { invoice: i2.pda, reason, sig: bad }, me.cookie);
  ok(r.status === 400, "a withdrawal signed by another wallet: " + r.error);
  r = await call("/api/withdraw", { invoice: i2.pda, reason, sig: await own(new Transaction().add(memoIx(org.publicKey, wm.memo)), org) }, me.cookie);
  ok(r.withdrawn, "withdrawn with the charity's own signature " + (r.error ?? ""));
  ok(/withdrew/.test((await act(s0, i2.pda)).error), "a withdrawn invoice can no longer be approved");
  const i3 = await post(pdf("H-" + id, 2, 45), { qty: 2, unit: 45 }, "H-" + id);
  r = await i3.send(me.cookie);
  ok((await inv(i3.pda)).aiHeld, `an overpriced invoice is held (risk ${r.note?.score})`);
  await act(ind, i3.pda, "veto");
  ok((await inv(i3.pda)).status === "vetoed", "the independent signer vetoed it");

  const home = await fetch(BASE + "/api/state").then((q) => q.json());
  ok(home.extra.some((q: { id: number }) => q.id === id) && id < 3e9, "the site knows the campaign; it stays out of the home list and totals (samples only)");
  console.log("all passed;", rec.meta.slug, "track", (await getState(0)).donations.find((d) => d.donor === A(donor))?.pda);
} finally {
  if (before === null) fs.rmSync(F, { force: true }); else fs.writeFileSync(F, before);
}
process.exit(0);
