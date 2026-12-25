// Local rehearsal of the v6 -> v7 upgrade (never touches devnet): starts on the v6 binary, creates
// campaigns under v6, upgrades the program in place, then checks the same accounts under v7.
// Run through scripts/migration-v7.sh, which starts the local validator.
import anchorPkg from "@anchor-lang/core";
import { createMint, getAccount, getOrCreateAssociatedTokenAccount, mintTo, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { execFileSync } from "child_process";
import { createHash } from "crypto";
import fs from "fs";
const { AnchorProvider, BN, Program, Wallet } = anchorPkg;
const [url, keyFile, v6so, v7so] = process.argv.slice(2);
if (!/127\.0\.0\.1|localhost/.test(url)) throw new Error("Local validator only");
const conn = new Connection(url, "confirmed");
const payer = Keypair.fromSecretKey(new Uint8Array(JSON.parse(fs.readFileSync(keyFile, "utf8"))));
const program = new Program(JSON.parse(fs.readFileSync(new URL("../target/idl/whitedon.json", import.meta.url))), new AnchorProvider(conn, new Wallet(payer), { commitment: "confirmed" }));
const pid = program.programId;
const pda = (...s) => PublicKey.findProgramAddressSync(s.map((x) => (typeof x === "string" ? Buffer.from(x) : x)), pid)[0];
const reg = (k, w) => pda(k, w.publicKey.toBuffer());
const h = (s) => createHash("sha256").update(s).digest();
const ro = (pubkey) => ({ pubkey, isSigner: false, isWritable: false });
const C = (id) => { const campaign = pda("campaign", new BN(id).toArrayLike(Buffer, "le", 8)); return { campaign, vault: pda("vault", campaign.toBuffer()), rules: pda("rules", campaign.toBuffer()), ext: pda("ext", campaign.toBuffer()) }; };
const inv = (c, x) => pda("invoice", c.campaign.toBuffer(), h(x));
const vkn = (n) => { const d = [...n].map(Number); let sum = 0; for (let i = 0; i < 9; i++) { const t = (d[i] + 9 - i) % 10; let x = (t * 2 ** (9 - i)) % 9; if (t && !x) x = 9; sum += x; } return n + ((10 - (sum % 10)) % 10); };
let bad = 0;
const ok = async (name, p) => { try { await p; console.log("ok   ", name); } catch (e) { bad++; console.log("FAIL ", name, String(e).slice(0, 300)); } };
const no = async (name, code, p) => { try { await p; bad++; console.log("FAIL ", name, "(went through)"); } catch (e) { const hit = (String(e) + JSON.stringify(e.logs ?? "")).includes(code); if (!hit) bad++; console.log(hit ? "ok   " : "FAIL ", name, hit ? `(refused: ${code})` : String(e).slice(0, 300)); } };

const K = Object.fromEntries(["desk", "sbDesk", "s0", "s1", "realInd", "sbInd", "auditor", "realSup", "sbSup", "sbWit"].map((k) => [k, Keypair.generate()]));
for (let i = 0; ; i++) { try { await conn.confirmTransaction(await conn.requestAirdrop(payer.publicKey, 500e9)); break; } catch (e) { if (i > 30) throw e; await new Promise((r) => setTimeout(r, 1000)); } }
await Promise.all(Object.values(K).map(async (k) => conn.confirmTransaction(await conn.requestAirdrop(k.publicKey, 5e9))));
const mint = await createMint(conn, payer, payer.publicKey, null, 6);
const ata = async (w) => (await getOrCreateAssociatedTokenAccount(conn, payer, mint, w)).address;
const orgAta = await ata(payer.publicKey), realAta = await ata(K.realSup.publicKey), sbAta = await ata(K.sbSup.publicKey);
await mintTo(conn, payer, mint, orgAta, payer, 1000e6);
const m = program.methods, config = pda("config");
const programData = PublicKey.findProgramAddressSync([pid.toBuffer()], new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111"))[0];
await m.initConfig(K.desk.publicKey, K.sbDesk.publicKey).accounts({ payer: payer.publicKey, config, program: pid, programData }).rpc();
const verify = (by, kind, entry, on = true) => m.verifyEntry(kind, on).accounts({ desk: by.publicKey, config, entry }).signers([by]).rpc();
for (const [k, by] of [[K.realInd, K.desk], [K.sbInd, K.sbDesk]]) { await m.applyIndependent("N", "T", "F", "L").accounts({ wallet: k.publicKey }).signers([k]).rpc(); await verify(by, 0, reg("independent", k)); }
for (const [k, by, n] of [[K.realSup, K.desk, "123456789"], [K.sbSup, K.sbDesk, "987654321"]]) { await m.applySupplier("S", [...Buffer.from(vkn(n))], "C").accounts({ wallet: k.publicKey }).signers([k]).rpc(); await verify(by, 1, reg("supplier", k)); }
await m.applyWitness("T", "I", "C").accounts({ wallet: K.sbWit.publicKey }).signers([K.sbWit]).rpc();
await verify(K.sbDesk, 2, reg("witness", K.sbWit));

const open = async (id, ind) => {
  const c = C(id);
  await m.createCampaign(new BN(id), 0, true, new BN(5000e6), `c${id}`, [K.s0.publicKey, ind ? ind.publicKey : K.s1.publicKey, ...(ind ? [K.s1.publicKey] : [])], 2, K.auditor.publicKey).accounts({ authority: payer.publicKey, mint, tokenProgram: TOKEN_PROGRAM_ID }).rpc();
  if (ind) {
    await m.adoptRules().accounts({ authority: payer.publicKey, campaign: c.campaign, independent: reg("independent", ind), rules: c.rules }).rpc();
    await m.acceptSeat().accounts({ independent: ind.publicKey, campaign: c.campaign, rules: c.rules }).signers([ind]).rpc();
  }
  await m.donate(new BN(200e6), 0).accounts({ donor: payer.publicKey, campaign: c.campaign, mint, vault: c.vault, donorToken: orgAta, tokenProgram: TOKEN_PROGRAM_ID }).rpc();
  return c;
};
const submit = (c, x, payee, rem) => m.submitInvoice([...h(x)], new BN(10e6), payee.publicKey, "t", "").accounts({ authority: payer.publicKey, campaign: c.campaign }).remainingAccounts(rem.map(ro)).rpc();
const audit = (c, x, s = 5, hold = false) => m.audit(s, hold).accounts({ auditor: K.auditor.publicKey, campaign: c.campaign, invoice: inv(c, x) }).signers([K.auditor]).rpc();
const approve = (c, x, s) => m.approve().accounts({ signer: s.publicKey, campaign: c.campaign, invoice: inv(c, x) }).signers([s]).rpc();
const execute = (c, x, payeeToken, rem) => m.execute().accounts({ payer: payer.publicKey, campaign: c.campaign, invoice: inv(c, x), mint, vault: c.vault, payeeToken, tokenProgram: TOKEN_PROGRAM_ID }).remainingAccounts(rem.map(ro)).rpc();
const confirm = (c, x, rem) => m.confirmDelivery([...h("p")], 1, 0).accounts({ witness: K.sbWit.publicKey, witnessReg: reg("witness", K.sbWit), invoice: inv(c, x), delivery: pda("delivery", inv(c, x).toBuffer(), K.sbWit.publicKey.toBuffer()) }).remainingAccounts(rem.map(ro)).signers([K.sbWit]).rpc();

console.log("--- under v6");
const legacy = await open(1, null), real = await open(2, K.realInd), test = await open(3, K.sbInd);
const rS = reg("supplier", K.realSup), sS = reg("supplier", K.sbSup), rI = reg("independent", K.realInd), sI = reg("independent", K.sbInd);
await ok("v6 lets a sandbox supplier into a real campaign (the hole)", submit(real, "hole", K.sbSup, [real.rules, sS]));
await submit(legacy, "l", K.realSup, []); await submit(real, "r", K.realSup, [real.rules, rS]); await ok("v6 ignores the extra account the new client sends", submit(test, "t", K.sbSup, [test.rules, sS, sI]));
for (const [c, x, who] of [[legacy, "l", K.s1], [real, "r", K.realInd], [real, "hole", K.realInd], [test, "t", K.sbInd]]) { await audit(c, x); await approve(c, x, K.s0); await approve(c, x, who); }
const before = await Promise.all([legacy, real, test].map((c) => conn.getAccountInfo(c.campaign)));

const deploy = async (so) => {
  execFileSync("solana", ["program", "deploy", so, "--program-id", pid.toBase58(), "--upgrade-authority", keyFile, "--keypair", keyFile, "--url", url], { stdio: ["ignore", "ignore", "inherit"] });
  await new Promise((r) => setTimeout(r, 3000));
};
console.log("--- upgrading to v7 on the local validator");
await deploy(v7so);

console.log("--- under v7");
const after = await Promise.all([legacy, real, test].map((c) => conn.getAccountInfo(c.campaign)));
await ok("campaign accounts are byte for byte the same", (async () => { after.forEach((a, i) => { if (!a.data.equals(before[i].data)) throw new Error("changed " + i); }); })());
for (const [n, c] of [["legacy", legacy], ["real", real], ["test", test]]) await ok(`${n} campaign still reads`, program.account.campaign.fetch(c.campaign));
await ok("Rules accounts still read", Promise.all([real, test].map((c) => program.account.rules.fetch(c.rules))));
await ok("legacy campaign pays as before", execute(legacy, "l", realAta, []));
await ok("real campaign pays its real supplier with the old accounts", execute(real, "r", realAta, [real.rules, rS]));
await no("sandbox invoice approved under v6 cannot be paid any more", "SandboxEntry", execute(real, "hole", sbAta, [real.rules, sS, rI, sI]));
await no("old test campaign, old client (no independent entry passed)", "SandboxEntry", execute(test, "t", sbAta, [test.rules, sS]));
await ok("old test campaign, new client (independent entry passed)", execute(test, "t", sbAta, [test.rules, sS, sI]));
await no("sandbox witness on the real campaign", "SandboxEntry", confirm(real, "r", [real.campaign, real.rules, rI, sI]));
await no("sandbox witness on a legacy campaign", "SandboxEntry", confirm(legacy, "l", [legacy.campaign, sI]));
await ok("sandbox witness on the old test campaign", confirm(test, "t", [test.campaign, test.rules, sI]));
await ok("old test campaign takes settings and keeps working", (async () => {
  await m.initExt().accounts({ payer: payer.publicKey, campaign: test.campaign }).rpc();
  await m.configure(new BN(0), new BN(3600), new BN(0), new BN(0)).accounts({ authority: payer.publicKey, campaign: test.campaign, mint, ext: test.ext }).rpc();
  await submit(test, "t2", K.sbSup, [test.rules, sS, sI]);
})());
await ok("payouts add up", (async () => { const a = Number((await getAccount(conn, realAta)).amount), b = Number((await getAccount(conn, sbAta)).amount); if (a !== 20e6 || b !== 10e6) throw new Error(`${a} ${b}`); })());
const young = await open(4, K.sbInd); // adopted under v7
await submit(young, "y", K.sbSup, [young.rules, sS]); await audit(young, "y"); await approve(young, "y", K.s0); await approve(young, "y", K.sbInd);

console.log("--- rolling back to v6");
await deploy(v6so);
await ok("a campaign opened under v7 still reads and pays under v6", (async () => { await program.account.campaign.fetch(young.campaign); await execute(young, "y", sbAta, [young.rules, sS]); })());
await ok("the older test campaign still pays under v6", (async () => { await audit(test, "t2"); await approve(test, "t2", K.s0); await approve(test, "t2", K.sbInd); await execute(test, "t2", sbAta, [test.rules, sS]); })());
console.log(bad ? `${bad} FAILED` : "all passed");
process.exit(bad ? 1 : 0);
