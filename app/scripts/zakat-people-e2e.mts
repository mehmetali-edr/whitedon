// End-to-end test of the zakat features on a running app (default http://localhost:3201), with local
// devnet demo keys standing in for wallets:
//  1. zakat for someone else: a demo hawl for "Grandmother" (an anonymous person hash), paying on her
//     behalf is refused without the permission confirmation, then paid; her receipt is hers, not Me's;
//  2. her yearly statement lists the gifts, each linked to its trail;
//  3. "I received it": the test witness issues a one-time code for the sample zakat delivery, the
//     recipient redeems it through the site, and the trail shows it.
// Run from app/: npx tsx --env-file=.env.local scripts/zakat-people-e2e.mts [base-url]
import fs from "node:fs";
import path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { AnchorProvider, Program, Wallet } from "@anchor-lang/core";
import { Connection, Keypair, PublicKey, Transaction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createMintToInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import cfg from "../lib/chain-config.json" with { type: "json" };
import idl from "../lib/idl/whitedon.json" with { type: "json" };
import { buildDonateTx, KIND } from "../lib/donate.ts";
import { memoIx } from "../lib/memo.ts";
import { signInAs } from "./signin.mts";
import { personSeed } from "../lib/people.ts";
import { statementRows } from "../lib/statement.ts";

const BASE = process.argv[2] ?? "http://localhost:3201";
const key = (n: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(path.resolve("..", ".keys", n + ".json"), "utf8"))));
const donor = key("donor-5"), org = key("org"), witness = key("showcase-witness");
const conn = new Connection(process.env.NEXT_PUBLIC_WHITEDON_RPC || cfg.rpc, "confirmed");
const wallet = donor.publicKey.toBase58();
// zakat records are private: the script signs in as the donor (Sign In With Solana) once
let sess: { cookie: string } | null = null;
const session = async () => (sess ??= await signInAs(BASE, donor));
{
  const anon = await fetch(BASE + "/api/zakat?wallet=" + wallet);
  if (anon.status !== 401) throw new Error("FAIL: zakat records answered without sign-in (" + anon.status + ")");
  const other = await signInAs(BASE, Keypair.generate());
  const peek = await fetch(BASE + "/api/zakat?wallet=" + wallet, { headers: { cookie: other.cookie } });
  if (peek.status !== 403) throw new Error("FAIL: another wallet read these zakat records (" + peek.status + ")");
  const poke = await fetch(BASE + "/api/zakat", { method: "POST", headers: { cookie: other.cookie }, body: JSON.stringify({ action: "demo-forward", wallet }) });
  if (poke.status !== 403) throw new Error("FAIL: another wallet changed these zakat records (" + poke.status + ")");
  console.log("✓ zakat records: no answer without sign-in (401), none to another wallet (403)");
}
const ok = (m: string) => console.log("✓", m);
const fail = (m: string) => { console.log("✗", m); process.exitCode = 1; };
const MINT = new PublicKey(cfg.mint);
const PID = new PublicKey(process.env.NEXT_PUBLIC_PROGRAM_ID || idl.address);
const pda = (...s: (Buffer | Uint8Array)[]) => PublicKey.findProgramAddressSync(s, PID)[0];
console.log("program", PID.toBase58(), "app", BASE);

async function api(body: object) {
  const r = await fetch(BASE + "/api/zakat", { method: "POST", headers: { cookie: (await session()).cookie }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error);
  return j;
}
async function send(tx: Transaction, signers: Keypair[]) {
  tx.feePayer = signers[0].publicKey;
  tx.recentBlockhash = (await conn.getLatestBlockhash()).blockhash;
  tx.sign(...signers);
  const sig = await conn.sendRawTransaction(tx.serialize());
  for (let i = 0; i < 60; i++) {
    const s = (await conn.getSignatureStatuses([sig])).value[0];
    if (s?.err) throw new Error("tx failed " + JSON.stringify(s.err));
    if (s?.confirmationStatus === "confirmed" || s?.confirmationStatus === "finalized") return sig;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error("timeout");
}

// ---- 1. zakat for Grandmother
const salt = randomBytes(16).toString("hex");
const person = createHash("sha256").update(personSeed(salt, "grandma")).digest("hex");
const ata = getAssociatedTokenAddressSync(MINT, donor.publicKey);
await send(new Transaction().add(createAssociatedTokenAccountIdempotentInstruction(org.publicKey, ata, donor.publicKey, MINT), createMintToInstruction(MINT, ata, org.publicKey, 20_000_000)), [org]);
ok("donor has 20 test dollars to pay with");
const nisab = 595 * 1.2, balance = 5000;
let p = await api({ action: "prepare", kind: "start", wallet, madhhab: "hanafi", balance, nisab, demo: true, person });
let sig = await send(new Transaction().add(memoIx(donor.publicKey, p.memo)), [donor]);
let v = await api({ action: "commit", record: p.record, sig });
ok("Grandmother's demo hawl started, signed by the donor's wallet " + sig.slice(0, 10));
const me = await (await fetch(BASE + "/api/zakat?wallet=" + wallet, { headers: { cookie: (await session()).cookie } })).json();
if (me.hawl?.startTx === sig) fail("Me shares Grandmother's hawl"); else ok("Me's hawl is separate");
v = await api({ action: "demo-forward", wallet, person });
if (!v.complete) fail("demo year did not complete");
const splits = [{ campaign: 3_000_000_001, amount: 3, kind: "zakat" }, { campaign: 3_000_000_006, amount: 2, kind: "zakat" }];
try {
  await api({ action: "prepare", kind: "pay", wallet, balance, nisab, niyyah: true, splits, person });
  fail("paying for someone else without their permission was accepted");
} catch (e) {
  ok("refused without the permission confirmation: " + (e as Error).message);
}
p = await api({ action: "prepare", kind: "pay", wallet, balance, nisab, niyyah: true, splits, person, onBehalf: true });
const tx = await buildDonateTx(conn, donor.publicKey, splits.map((s) => ({ campaignId: s.campaign, amount: s.amount })), KIND.zakat);
tx.add(memoIx(donor.publicKey, p.memo));
sig = await send(tx, [donor]);
v = await api({ action: "commit", record: p.record, sig });
const rec = v.receipts.at(-1);
if (rec?.onBehalf && rec.zakat === 5) ok(`paid $5 zakat on Grandmother's behalf in one signature: ${sig}`); else fail("receipt " + JSON.stringify(rec));
if (JSON.stringify(rec).includes("Grandmother")) fail("a name reached the server"); else ok("the server holds no name, only the person hash");

// ---- 2. her statement
await new Promise((r) => setTimeout(r, 6000));
const state = await (await fetch(BASE + "/api/state", { cache: "no-store" })).json();
const mine = (state.donations ?? []).filter((d: { donor: string }) => d.donor === wallet);
const rows = statementRows(v.receipts, mine, wallet, [], false); // her gifts only: never the wallet owner's own
if (rows.length === 2 && rows.every((r) => r.track && r.status === "verified")) ok(`statement: ${rows.length} gifts, each linked to its trail (${rows.map((r) => r.track).join(", ")})`); else fail("statement rows " + JSON.stringify(rows));
const page = await fetch(BASE + "/zakat/statement");
if (page.ok) ok("statement page serves"); else fail("statement page " + page.status);

// ---- 3. "I received it" with a one-time code
const program = new Program({ ...idl, address: PID.toBase58() } as never, new AnchorProvider(conn, new Wallet(witness), { commitment: "confirmed" }));
const camp = pda(Buffer.from("campaign"), Buffer.from(new BigUint64Array([3_000_000_001n]).buffer));
const file = fs.readFileSync("public/samples/sample-invoice-quake-food-parcels-2.pdf");
const invoice = pda(Buffer.from("invoice"), camp.toBuffer(), createHash("sha256").update(file).digest());
const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const raw = Array.from(randomBytes(8), (x) => A[x % A.length]).join("");
const code = `WD-${raw.slice(0, 4)}-${raw.slice(4)}`;
const proof = createHash("sha256").update(code).digest();
const rules = pda(Buffer.from("rules"), camp.toBuffer());
const r0 = await (program.account as never as { rules: { fetch(k: PublicKey): Promise<{ independent: PublicKey }> } }).rules.fetch(rules);
sig = await (program.methods as never as { issueReceiptCode(p: number[], a: number): { accounts(a: object): { remainingAccounts(r: object[]): { rpc(): Promise<string> } } } })
  .issueReceiptCode([...proof], 2)
  .accounts({ witness: witness.publicKey, witnessReg: pda(Buffer.from("witness"), witness.publicKey.toBuffer()), campaign: camp, invoice, receipt: pda(Buffer.from("receipt"), invoice.toBuffer(), proof) })
  .remainingAccounts([rules, pda(Buffer.from("independent"), r0.independent.toBuffer()), pda(Buffer.from("asnaf"), invoice.toBuffer())].map((pubkey) => ({ pubkey, isSigner: false, isWritable: false })))
  .rpc();
ok("the test witness issued a one-time code; only its fingerprint is on chain " + sig.slice(0, 10));
const bad = await fetch(BASE + "/api/receipt", { method: "POST", body: JSON.stringify({ invoice: invoice.toBase58(), code: "WD-AAAA-AAAA" }) }).then((r) => r.json());
if (bad.ok) fail("a wrong code was accepted"); else ok("a wrong code is refused: " + bad.error);
const good = await fetch(BASE + "/api/receipt", { method: "POST", body: JSON.stringify({ invoice: invoice.toBase58(), code }) }).then((r) => r.json());
if (good.ok) ok("the recipient redeemed the code through the site (no wallet): " + good.sig); else fail("redeem " + good.error);
const again = await fetch(BASE + "/api/receipt", { method: "POST", body: JSON.stringify({ invoice: invoice.toBase58(), code }) }).then((r) => r.json());
if (again.ok) fail("a code worked twice"); else ok("the code works once: " + again.error);
await new Promise((r) => setTimeout(r, 6000));
const s2 = await (await fetch(BASE + "/api/state", { cache: "no-store" })).json();
const inv = (s2.invoices ?? []).find((i: { pda: string }) => i.pda === invoice.toBase58());
if (inv?.asnaf === 2 && inv?.receipts?.some((r: { confirmed: boolean; byCode: boolean }) => r.confirmed && r.byCode)) ok("the site shows the asnaf tag (Masakin) and the recipient's confirmation"); else fail("state " + JSON.stringify({ asnaf: inv?.asnaf, receipts: inv?.receipts }));
console.log(process.exitCode ? "FAILED" : "ALL PASSED");
