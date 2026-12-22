// Devnet check: a Squads v4 multisig vault is a WhiteDon signer. The multisig's members vote in Squads,
// and Squads' vault PDA signs WhiteDon's approve instruction; with a second signer that pays the invoice.
// Run from a folder with @sqds/multisig, @solana/web3.js, @anchor-lang/core, @solana/spl-token installed:
//   node squads-signer.mjs <path to whitedon repo>
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import * as multisig from "@sqds/multisig";
import anchorPkg from "@anchor-lang/core";
import { Connection, Keypair, PublicKey, TransactionMessage } from "@solana/web3.js";
import { getOrCreateAssociatedTokenAccount, mintTo, getAccount, TOKEN_PROGRAM_ID } from "@solana/spl-token";

const anchor = anchorPkg;
const repo = process.argv[2] ?? "..";
const key = (n) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(path.join(repo, ".keys", n + ".json"), "utf8"))));
const org = key("org"), auditor = key("auditor"), s0 = key("signer-0"), s1 = key("signer-1"), supplier = key("supplier-0");
const conn = new Connection(process.env.RPC || "https://api.devnet.solana.com", "confirmed");
const idl = JSON.parse(fs.readFileSync(path.join(repo, "target/idl/whitedon.json"), "utf8"));
const provider = new anchor.AnchorProvider(conn, new anchor.Wallet(org), { commitment: "confirmed" });
const program = new anchor.Program(idl, provider);
const MINT = new PublicKey("3bB2dB3uXeFDqUxXV9FkMK9vr5y54bhxEnbVojhxRLug");
const BN = anchor.BN;
const ok = (m) => console.log("ok ", m);

// 1. A 2-of-2 Squads multisig (members signer-0 and signer-1) and its vault PDA.
const createKey = Keypair.generate();
const [msPda] = multisig.getMultisigPda({ createKey: createKey.publicKey });
const [vault] = multisig.getVaultPda({ multisigPda: msPda, index: 0 });
const [cfg] = multisig.getProgramConfigPda({});
const treasury = (await multisig.accounts.ProgramConfig.fromAccountAddress(conn, cfg)).treasury;
const all = multisig.types.Permissions.all();
await conn.confirmTransaction(await multisig.rpc.multisigCreateV2({
  connection: conn, treasury, createKey, creator: org, multisigPda: msPda, configAuthority: null, threshold: 2,
  members: [{ key: s0.publicKey, permissions: all }, { key: s1.publicKey, permissions: all }], timeLock: 0, rentCollector: null,
}));
ok(`Squads multisig ${msPda.toBase58()}, vault ${vault.toBase58()}`);

// 2. A WhiteDon test campaign whose signers are [Squads vault, signer-0], threshold 2.
const id = new BN(2_000_000_000 + Math.floor(Math.random() * 1e6));
const [campaign] = PublicKey.findProgramAddressSync([Buffer.from("campaign"), id.toArrayLike(Buffer, "le", 8)], program.programId);
const [vaultTok] = PublicKey.findProgramAddressSync([Buffer.from("vault"), campaign.toBuffer()], program.programId);
await program.methods.createCampaign(id, 0, false, new BN(50e6), "Squads signer check", [vault, s0.publicKey], 2, auditor.publicKey)
  .accounts({ authority: org.publicKey, mint: MINT, tokenProgram: TOKEN_PROGRAM_ID }).rpc();
const orgAta = (await getOrCreateAssociatedTokenAccount(conn, org, MINT, org.publicKey)).address;
await mintTo(conn, org, MINT, orgAta, org, 20e6);
await program.methods.donate(new BN(20e6), 0).accounts({ donor: org.publicKey, campaign, mint: MINT, vault: vaultTok, donorToken: orgAta, tokenProgram: TOKEN_PROGRAM_ID }).rpc();
const hash = createHash("sha256").update("squads-" + id.toString()).digest();
await program.methods.submitInvoice([...hash], new BN(5e6), supplier.publicKey, "Squads check: 1 hygiene kit", "").accounts({ authority: org.publicKey, campaign }).rpc();
const [invoice] = PublicKey.findProgramAddressSync([Buffer.from("invoice"), campaign.toBuffer(), hash], program.programId);
await program.methods.audit(5, false).accounts({ auditor: auditor.publicKey, campaign, invoice }).signers([auditor]).rpc();
ok(`campaign #${id} with the Squads vault as signer 1; invoice $5 posted and audited`);

// 3. The members vote in Squads; Squads' vault PDA signs WhiteDon's approve.
const ix = await program.methods.approve().accounts({ signer: vault, campaign, invoice }).instruction();
const msg = new TransactionMessage({ payerKey: vault, recentBlockhash: (await conn.getLatestBlockhash()).blockhash, instructions: [ix] });
const transactionIndex = 1n;
await conn.confirmTransaction(await multisig.rpc.vaultTransactionCreate({ connection: conn, feePayer: org, multisigPda: msPda, transactionIndex, creator: s0.publicKey, vaultIndex: 0, ephemeralSigners: 0, transactionMessage: msg, signers: [s0] }));
await conn.confirmTransaction(await multisig.rpc.proposalCreate({ connection: conn, feePayer: org, creator: s0, multisigPda: msPda, transactionIndex }));
await conn.confirmTransaction(await multisig.rpc.proposalApprove({ connection: conn, feePayer: org, member: s0, multisigPda: msPda, transactionIndex }));
await conn.confirmTransaction(await multisig.rpc.proposalApprove({ connection: conn, feePayer: org, member: s1, multisigPda: msPda, transactionIndex }));
const sig = await multisig.rpc.vaultTransactionExecute({ connection: conn, feePayer: org, multisigPda: msPda, transactionIndex, member: s0.publicKey, signers: [s0] });
await conn.confirmTransaction(sig);
let inv = await program.account.invoice.fetch(invoice);
if (inv.approvals !== 1) throw new Error("vault approval not recorded: " + inv.approvals);
ok(`Squads vault approved the invoice (members 2 of 2 in Squads), tx ${sig}`);

// 4. The second WhiteDon signer approves; the program pays the supplier.
await program.methods.approve().accounts({ signer: s0.publicKey, campaign, invoice }).signers([s0]).rpc();
const before = Number((await getAccount(conn, (await getOrCreateAssociatedTokenAccount(conn, org, MINT, supplier.publicKey)).address)).amount);
const supAta = (await getOrCreateAssociatedTokenAccount(conn, org, MINT, supplier.publicKey)).address;
const paid = await program.methods.execute().accounts({ payer: org.publicKey, campaign, invoice, mint: MINT, vault: vaultTok, payeeToken: supAta, tokenProgram: TOKEN_PROGRAM_ID }).rpc();
inv = await program.account.invoice.fetch(invoice);
const after = Number((await getAccount(conn, supAta)).amount);
if (!inv.status.paid || after - before !== 5e6) throw new Error("not paid");
ok(`paid the supplier $5 after the Squads vault and signer-0 approved, tx ${paid}`);
console.log("all passed");
