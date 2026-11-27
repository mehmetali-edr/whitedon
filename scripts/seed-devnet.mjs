// Seeds WhiteDon on devnet: test-dollar mint, demo keys, 6 campaigns,
// donations and a few already-paid invoices. Safe to re-run (skips what exists).
//
// Run from the repo root on Windows:  node scripts/seed-devnet.mjs
// Payer: the WSL Solana CLI wallet (read at runtime, never copied).
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import anchorPkg from "@anchor-lang/core";
import * as spl from "@solana/spl-token";
import web3 from "@solana/web3.js";

const { AnchorProvider, Program, BN, Wallet } = anchorPkg;
const { Connection, Keypair, PublicKey, SystemProgram, Transaction, LAMPORTS_PER_SOL } = web3;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const KEYS = path.join(ROOT, ".keys");
const CFG_PATH = path.join(ROOT, "app/lib/chain-config.json");
const IDL = JSON.parse(fs.readFileSync(path.join(ROOT, "target/idl/whitedon.json"), "utf8"));
const RPC = process.env.WHITEDON_RPC || "https://api.devnet.solana.com";
const PAYER_PATH = process.env.PAYER || "\\\\wsl.localhost\\Ubuntu\\home\\mali\\.config\\solana\\id.json";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(KEYS, { recursive: true });
function key(name) {
  const p = path.join(KEYS, name + ".json");
  if (!fs.existsSync(p)) fs.writeFileSync(p, JSON.stringify([...Keypair.generate().secretKey]));
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(p, "utf8"))));
}

const conn = new Connection(RPC, "confirmed");
const payer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(PAYER_PATH, "utf8"))));
const org = key("org");
const auditor = key("auditor");
const signers = [0, 1, 2].map((i) => key("signer-" + i));
const donors = [0, 1, 2, 3, 4, 5].map((i) => key("donor-" + i));
const suppliers = [0, 1, 2].map((i) => key("supplier-" + i));

const provider = new AnchorProvider(conn, new Wallet(org), { commitment: "confirmed" });
const program = new Program(IDL, provider);
const units = (usd) => new BN(Math.round(usd * 1e6));

async function send(tx, signersList, label) {
  for (let attempt = 1; ; attempt++) {
    try {
      tx.feePayer = signersList[0].publicKey;
      tx.recentBlockhash = (await conn.getLatestBlockhash()).blockhash;
      tx.signatures = [];
      tx.sign(...signersList);
      const sig = await conn.sendRawTransaction(tx.serialize());
      await conn.confirmTransaction(sig, "confirmed");
      console.log("  ✓", label, sig.slice(0, 12));
      await sleep(350);
      return sig;
    } catch (e) {
      const msg = String(e?.message || e);
      if (attempt >= 5 || /custom program error|already in use/.test(msg)) throw e;
      console.log("  … retry", label, msg.slice(0, 80));
      await sleep(1500 * attempt);
    }
  }
}

async function fund(kp, sol) {
  const bal = await conn.getBalance(kp.publicKey);
  if (bal >= sol * LAMPORTS_PER_SOL * 0.6) return;
  const tx = new Transaction().add(
    SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: kp.publicKey, lamports: Math.round(sol * LAMPORTS_PER_SOL) - bal })
  );
  await send(tx, [payer], "fund " + kp.publicKey.toBase58().slice(0, 6));
}

const campaignPda = (id) =>
  PublicKey.findProgramAddressSync([Buffer.from("campaign"), new BN(id).toArrayLike(Buffer, "le", 8)], program.programId)[0];
const vaultPda = (c) => PublicKey.findProgramAddressSync([Buffer.from("vault"), c.toBuffer()], program.programId)[0];
const donationPda = (c, i) =>
  PublicKey.findProgramAddressSync([Buffer.from("donation"), c.toBuffer(), new BN(i).toArrayLike(Buffer, "le", 8)], program.programId)[0];
const invoicePda = (c, h) => PublicKey.findProgramAddressSync([Buffer.from("invoice"), c.toBuffer(), h], program.programId)[0];
const hashOf = (s) => createHash("sha256").update(s).digest();

// --------------------------------------------------------------- data
const CAMPAIGNS = [
  { id: 1, cat: 0, urgent: true, goal: 50000, title: "Earthquake emergency relief", gifts: [5000, 2500, 4200, 1800, 3100, 900] },
  { id: 2, cat: 1, urgent: false, goal: 12000, title: "A library for 300 village kids", gifts: [1500, 1200, 900, 600] },
  { id: 3, cat: 2, urgent: false, goal: 18000, title: "Neighborhood mosque roof repair", gifts: [2500, 1800, 1100, 700] },
  { id: 4, cat: 3, urgent: false, goal: 8000, title: "Winter shelter for street animals", gifts: [1200, 950, 600, 300] },
  { id: 5, cat: 4, urgent: false, goal: 15000, title: "10,000 saplings after the wildfire", gifts: [2400, 1600, 1000, 600] },
  { id: 6, cat: 5, urgent: false, goal: 24000, title: "Scholarships for 40 engineering students", gifts: [4000, 2500, 1500, 1000] },
];
// paid: true = already approved and paid during seeding; false = left pending for the live demo.
const INVOICES = [
  { c: 1, qty: 200, item: "Thermal blanket", unit: 16, supplier: 0, paid: true, score: 8 },
  { c: 1, qty: 500, item: "Hot meal", unit: 4, supplier: 1, paid: true, score: 5 },
  { c: 1, qty: 40, item: "Family tent (4-person)", unit: 310, supplier: 2, paid: false },
  { c: 2, qty: 12, item: "Bookshelf (oak)", unit: 140, supplier: 0, paid: true, score: 10 },
  { c: 3, qty: 180, item: "Roof tile bundle", unit: 22, supplier: 1, paid: true, score: 12 },
  { c: 4, qty: 60, item: "Insulated kennel", unit: 45, supplier: 2, paid: true, score: 9 },
  { c: 5, qty: 2000, item: "Pine sapling", unit: 1.1, supplier: 0, paid: true, score: 6 },
  { c: 6, qty: 10, item: "Monthly student stipend", unit: 150, supplier: 1, paid: true, score: 4 },
];

// --------------------------------------------------------------- run
console.log("payer", payer.publicKey.toBase58(), (await conn.getBalance(payer.publicKey)) / LAMPORTS_PER_SOL, "SOL");
const existing = fs.existsSync(CFG_PATH) ? JSON.parse(fs.readFileSync(CFG_PATH, "utf8")) : {};

await fund(org, 0.3);
for (const d of donors) await fund(d, 0.02);

let mint = existing.mint && existing.mint !== "11111111111111111111111111111111" && existing.programId === IDL.address ? new PublicKey(existing.mint) : null;
if (!mint) {
  mint = await spl.createMint(conn, org, org.publicKey, null, 6);
  console.log("  ✓ mint", mint.toBase58());
}
const cfg = {
  cluster: "devnet",
  rpc: "https://api.devnet.solana.com", // public default; private RPC goes in app/.env.local
  programId: IDL.address,
  mint: mint.toBase58(),
  token: "tUSD",
  org: org.publicKey.toBase58(),
  auditor: auditor.publicKey.toBase58(),
  signers: signers.map((s) => s.publicKey.toBase58()),
  suppliers: suppliers.map((s) => s.publicKey.toBase58()),
};
fs.writeFileSync(CFG_PATH, JSON.stringify(cfg, null, 2));

const ata = async (owner) => (await spl.getOrCreateAssociatedTokenAccount(conn, org, mint, owner)).address;
const supplierAtas = [];
for (const s of suppliers) supplierAtas.push(await ata(s.publicKey));

for (const c of CAMPAIGNS) {
  const pda = campaignPda(c.id);
  console.log("campaign", c.id, c.title);
  if (!(await conn.getAccountInfo(pda))) {
    const tx = await program.methods
      .createCampaign(new BN(c.id), c.cat, c.urgent, units(c.goal), c.title, signers.map((s) => s.publicKey), 2, auditor.publicKey)
      .accounts({ authority: org.publicKey, mint, tokenProgram: spl.TOKEN_PROGRAM_ID })
      .transaction();
    await send(tx, [org], "create");
  }
  let state = await program.account.campaign.fetch(pda);
  for (let i = state.donationCount.toNumber(); i < c.gifts.length; i++) {
    const donor = donors[(i + c.id) % donors.length];
    const donorAta = await ata(donor.publicKey);
    const tx = new Transaction()
      .add(spl.createMintToInstruction(mint, donorAta, org.publicKey, units(c.gifts[i]).toNumber()))
      .add(
        await program.methods
          .donate(units(c.gifts[i]))
          .accounts({ donor: donor.publicKey, campaign: pda, mint, vault: vaultPda(pda), donorToken: donorAta, donation: donationPda(pda, i), tokenProgram: spl.TOKEN_PROGRAM_ID })
          .instruction()
      );
    await send(tx, [donor, org], `donate $${c.gifts[i]}`);
  }

  for (const inv of INVOICES.filter((x) => x.c === c.id)) {
    const desc = `${inv.qty} × ${inv.item} @ $${inv.unit}`;
    const hash = hashOf(`whitedon-seed:${c.id}:${desc}`);
    const ipda = invoicePda(pda, hash);
    if (await conn.getAccountInfo(ipda)) continue;
    const amount = units(inv.qty * inv.unit);
    const tx = new Transaction().add(
      await program.methods
        .submitInvoice([...hash], amount, suppliers[inv.supplier].publicKey, desc, `ipfs://whitedon-demo/${hash.toString("hex").slice(0, 16)}`)
        .accounts({ authority: org.publicKey, campaign: pda, invoice: ipda })
        .instruction()
    );
    if (!inv.paid) {
      await send(tx, [org], "invoice (pending) " + desc);
      continue;
    }
    tx.add(await program.methods.audit(inv.score, false).accounts({ auditor: auditor.publicKey, campaign: pda, invoice: ipda }).instruction());
    for (const s of signers.slice(0, 2))
      tx.add(await program.methods.approve().accounts({ signer: s.publicKey, campaign: pda, invoice: ipda }).instruction());
    tx.add(
      await program.methods
        .execute()
        .accounts({ payer: org.publicKey, campaign: pda, invoice: ipda, mint, vault: vaultPda(pda), payeeToken: supplierAtas[inv.supplier], tokenProgram: spl.TOKEN_PROGRAM_ID })
        .instruction()
    );
    await send(tx, [org, auditor, signers[0], signers[1]], "invoice paid " + desc);
  }
}
console.log("done. payer left:", (await conn.getBalance(payer.publicKey)) / LAMPORTS_PER_SOL, "SOL");
