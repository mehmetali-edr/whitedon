// R03: the settlement engine against a LOCAL VALIDATOR running the real v9.1 program (no keys stored:
// every keypair is made in memory, funded by the validator's airdrop).
//
//   WSL:   solana-test-validator --reset --ledger /tmp/wd-settle-ledger \
//            --bpf-program 4Tdr913yzFNB2XS9vbdLEVqGttYYgNwQHhbePNqhPxDX <path>/whitedon.so
//   app/:  npx tsx scripts/settlement-localnet.mts            (RPC defaults to http://127.0.0.1:8899)
//
// Cases: the happy path with the real donate instruction; a process stopped right after the send and
// restarted (the same transaction is found, one funding); a record whose token or campaign does not
// match what the chain holds is refused (needs_review), never verified.
process.env.NEXT_PUBLIC_PROGRAM_ID ??= "4Tdr913yzFNB2XS9vbdLEVqGttYYgNwQHhbePNqhPxDX";
const { Connection, Keypair, LAMPORTS_PER_SOL } = await import("@solana/web3.js");
const { AnchorProvider, BN, Wallet } = await import("@anchor-lang/core");
const spl = await import("@solana/spl-token");
const { getProgram, campaignPda, vaultPda } = await import("../lib/chain.ts");
const { clusterOf, synthQuote } = await import("../lib/settlement/model.ts");
const { settler } = await import("../lib/settlement/engine.ts");
const { makeChainPort } = await import("../lib/settlement/chainPort.ts");
import type { Settlement } from "../lib/settlement/model.ts";

const RPC = process.env.RPC ?? "http://127.0.0.1:8899";
const conn = new Connection(RPC, "confirmed");
const cluster = clusterOf(await conn.getGenesisHash(), RPC);
if (cluster !== "localnet") throw new Error(`Refusing: ${RPC} is ${cluster}, not a local validator.`);
const ok = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) process.exitCode = 1; };

const fund = async (k: InstanceType<typeof Keypair>) => { await conn.confirmTransaction(await conn.requestAirdrop(k.publicKey, 5 * LAMPORTS_PER_SOL), "confirmed"); };
const org = Keypair.generate(), partner = Keypair.generate();
await fund(org); await fund(partner);
const program = getProgram(new AnchorProvider(conn, new Wallet(org), { commitment: "confirmed" }));
const mint = await spl.createMint(conn, org, org.publicKey, null, 6);
const otherMint = await spl.createMint(conn, org, org.publicKey, null, 6);
const signers = [Keypair.generate(), Keypair.generate(), Keypair.generate()].map((k) => k.publicKey);
async function campaign(id: number) {
  const pda = campaignPda(id);
  await program.methods.createCampaign(new BN(id), 5, false, new BN("6000000000"), "Local scholarship test", signers, 2, Keypair.generate().publicKey).accounts({ authority: org.publicKey, campaign: pda, mint, vault: vaultPda(pda), tokenProgram: spl.TOKEN_PROGRAM_ID }).rpc();
  return pda;
}
const A = 9_000_000_001 + Math.floor(Math.random() * 1000), B = A + 5000;
await campaign(A); await campaign(B);
const ata = await spl.getOrCreateAssociatedTokenAccount(conn, partner, mint, partner.publicKey);
await spl.mintTo(conn, org, mint, ata.address, org, 10_000_000_000n);

const mem = new Map<string, Settlement>();
let dead = false, stopOn: ((s: Settlement) => boolean) | null = null;
const store = {
  async get(k: string) { return structuredClone(mem.get(k) ?? null); },
  async update(k: string, fn: (c: Settlement | null) => Settlement | null) {
    const n = fn(structuredClone(mem.get(k) ?? null));
    if (dead || (n && stopOn?.(n))) { dead = true; throw new Error("process stopped"); }
    if (n) mem.set(k, structuredClone(n));
    return structuredClone(n);
  },
};
let clock = Math.floor(Date.now() / 1000);
const port = makeChainPort(conn, partner, cluster);
const vault = async (id: number) => BigInt((await conn.getTokenAccountBalance(vaultPda(campaignPda(id)))).value.amount);
const facts = (key: string, campaign: number) => ({ id: "P-" + key, key, state: "succeeded", fund: "zakat" as const, campaign, grossFils: 100_000, quote: synthQuote(100_000, 2_850, clock), mode: "settlement_sim" });
async function until(key: string, campaign: number, done: (s: Settlement | null) => boolean) {
  let s: Settlement | null = null;
  for (let i = 0; i < 40; i++) { s = await settler(store, port, () => clock).onPayment(facts(key, campaign)); if (done(s)) break; await new Promise((r) => setTimeout(r, 1500)); }
  return s;
}

// 1. happy path
let before = await vault(A);
let s = await until("I-happy", A, (x) => x?.state === "verified" || x?.state === "needs_review");
ok(s?.state === "verified", `happy path verified (${s?.state}${s?.review ? ": " + s.review : ""})`);
ok((await vault(A)) - before === 272294077n, `vault +${(await vault(A)) - before} units (expected 272294077)`);

// 2. stopped right after the send, then restarted after the lease ran out
before = await vault(A);
stopOn = (x) => x.state === "submitted";
try { await settler(store, port, () => clock).onPayment(facts("I-crash", A)); } catch (e) { console.log("       stopped:", (e as Error).message); }
stopOn = null; dead = false; clock += 120;
s = await until("I-crash", A, (x) => x?.state === "verified" || x?.state === "needs_review");
ok(s?.state === "verified" && s.attempts.length === 1, `restart found the same transaction (${s?.state}, ${s?.attempts.length} attempt)`);
ok((await vault(A)) - before === 272294077n, "funded exactly once after the restart");

// 3. a record whose token does not match the chain: refused
stopOn = (x) => x.state === "submitted";
try { await settler(store, port, () => clock).onPayment(facts("I-mint", A)); } catch { /* stopped */ }
stopOn = null; dead = false; clock += 120;
mem.set("I-mint", { ...mem.get("I-mint")!, mint: otherMint.toBase58() });
s = await until("I-mint", A, (x) => x?.state === "verified" || x?.state === "needs_review");
ok(s?.state === "needs_review" && /another token/.test(s.review ?? ""), `wrong mint refused (${s?.review})`);

// 4. a record expecting another campaign than the one funded: refused
stopOn = (x) => x.state === "submitted";
try { await settler(store, port, () => clock).onPayment(facts("I-camp", A)); } catch { /* stopped */ }
stopOn = null; dead = false; clock += 120;
mem.set("I-camp", { ...mem.get("I-camp")!, campaign: B });
s = await until("I-camp", A, (x) => x?.state === "verified" || x?.state === "needs_review");
ok(s?.state === "needs_review" && /another campaign/.test(s.review ?? ""), `wrong campaign refused (${s?.review})`);
