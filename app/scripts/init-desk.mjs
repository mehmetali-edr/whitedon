// One-time v6 setup on devnet: makes the verification desk key (.keys/desk.json, separate from the AI
// Auditor key) and calls init_config as the program's upgrade authority (the WSL deploy wallet).
// The sandbox registrar is derived from the org key, exactly like lib/desk.ts does on the server.
// Usage (from app/): RPC=<devnet rpc> node scripts/init-desk.mjs
import fs from "node:fs";
import { createHash } from "node:crypto";
import anchorPkg from "@anchor-lang/core";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";

const { AnchorProvider, Program, Wallet } = anchorPkg;
const idl = JSON.parse(fs.readFileSync(new URL("../lib/idl/whitedon.json", import.meta.url)));
const keyFile = (n) => new URL(`../../.keys/${n}.json`, import.meta.url);
const load = (p) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(p, "utf8"))));

const payer = load(process.env.PAYER || "\\\\wsl.localhost\\Ubuntu\\home\\mali\\.config\\solana\\id.json");
if (!fs.existsSync(keyFile("desk"))) fs.writeFileSync(keyFile("desk"), JSON.stringify([...Keypair.generate().secretKey]));
const desk = load(keyFile("desk"));
const org = load(keyFile("org"));
const sandbox = Keypair.fromSeed(createHash("sha256").update("whitedon-sandbox-desk|").update(Buffer.from(org.secretKey)).digest());

const conn = new Connection(process.env.RPC || "https://api.devnet.solana.com", "confirmed");
const program = new Program(idl, new AnchorProvider(conn, new Wallet(payer), { commitment: "confirmed" }));
const pid = program.programId;
const config = PublicKey.findProgramAddressSync([Buffer.from("config")], pid)[0];
const programData = PublicKey.findProgramAddressSync([pid.toBuffer()], new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111"))[0];

if (await conn.getAccountInfo(config)) {
  console.log("config exists");
} else {
  const sig = await program.methods.initConfig(desk.publicKey, sandbox.publicKey).accounts({ payer: payer.publicKey, config, program: pid, programData }).rpc();
  console.log("init_config", sig);
}
const cfg = await program.account.config.fetch(config);
console.log("desk", cfg.admin.toBase58(), "sandbox registrar", cfg.sandboxAdmin.toBase58(), "auditor differs:", cfg.admin.toBase58() !== load(keyFile("auditor")).publicKey.toBase58());
