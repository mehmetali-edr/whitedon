// Devnet check for the zakat rule: a demo donor gives $20 zakat to the
// earthquake campaign (accepted) and tries the library campaign (rejected).
// Run from the repo root: node scripts/check-zakat.mjs
import fs from "node:fs";
import anchorPkg from "@anchor-lang/core";
import * as spl from "@solana/spl-token";
import web3 from "@solana/web3.js";

const { AnchorProvider, Program, BN, Wallet } = anchorPkg;
const { Connection, Keypair, PublicKey, Transaction } = web3;
const env = fs.existsSync("app/.env.local") ? fs.readFileSync("app/.env.local", "utf8") : "";
const RPC = env.match(/^NEXT_PUBLIC_WHITEDON_RPC=(.+)$/m)?.[1]?.trim() || "https://api.devnet.solana.com";
const idl = JSON.parse(fs.readFileSync("target/idl/whitedon.json", "utf8"));
const cfg = JSON.parse(fs.readFileSync("app/lib/chain-config.json", "utf8"));
const key = (n) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(`.keys/${n}.json`, "utf8"))));
const conn = new Connection(RPC, "confirmed");
const org = key("org");
const donor = key("donor-0");
// These checks send real devnet transactions. They never pick a program by themselves: pass the one to
// test in PROGRAM_ID (e.g. the test program 4Tdr…). The live program needs an explicit --live as well.
const LIVE = "Gu1yUXDiByD1bJc32mCkzHESejatt8qFYgDcfuU3RGdu";
const target = process.env.PROGRAM_ID;
if (!target) { console.error("Set PROGRAM_ID to the program to test (e.g. the test program)."); process.exit(1); }
if (target === LIVE && !process.argv.includes("--live")) { console.error("PROGRAM_ID is the live program: add --live only if that is really meant."); process.exit(1); }
idl.address = target;
const program = new Program(idl, new AnchorProvider(conn, new Wallet(org), {}));
const mint = new PublicKey(cfg.mint);
const pda = (seeds) => PublicKey.findProgramAddressSync(seeds, program.programId)[0];
const campaign = (id) => pda([Buffer.from("campaign"), new BN(id).toArrayLike(Buffer, "le", 8)]);

async function zakat(id) {
  const c = campaign(id);
  const state = await program.account.campaign.fetch(c);
  const donorAta = spl.getAssociatedTokenAddressSync(mint, donor.publicKey);
  const tx = new Transaction()
    .add(spl.createMintToInstruction(mint, donorAta, org.publicKey, 20e6))
    .add(
      await program.methods
        .donate(new BN(20e6), 1)
        .accounts({
          donor: donor.publicKey, campaign: c, mint,
          vault: pda([Buffer.from("vault"), c.toBuffer()]),
          donorToken: donorAta,
          donation: pda([Buffer.from("donation"), c.toBuffer(), state.donationCount.toArrayLike(Buffer, "le", 8)]),
          tokenProgram: spl.TOKEN_PROGRAM_ID,
        })
        .instruction()
    );
  tx.feePayer = org.publicKey;
  tx.recentBlockhash = (await conn.getLatestBlockhash()).blockhash;
  tx.sign(org, donor);
  try {
    const sig = await conn.sendRawTransaction(tx.serialize());
    await conn.confirmTransaction(sig, "confirmed");
    const after = await program.account.campaign.fetch(c);
    console.log(`campaign ${id}: zakat ACCEPTED, zakat_raised = $${after.zakatRaised.toNumber() / 1e6}`);
  } catch (e) {
    const s = String(e?.message ?? e) + JSON.stringify(e?.transactionLogs ?? e?.logs ?? "");
    console.log(`campaign ${id}: zakat REJECTED`, /ZakatNotEligible|0x1785/.test(s) ? "(ZakatNotEligible)" : s.slice(0, 200));
  }
}

await zakat(1);
await zakat(2);
