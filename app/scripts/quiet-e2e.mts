// "Give quietly", end to end against a running site (default the local server on 3201): a throwaway
// giver gives $1 of test dollars to a TEST campaign (never a public one), then marks it quiet with a wallet
// signature. Checks: someone else's signature is refused, the gift is listed as quiet, and the tracking
// page hides the wallet and amount from others but not from the signed-in giver.
//   npx tsx --conditions=react-server --env-file=.env.local scripts/quiet-e2e.mts <test-campaign-id> [base-url]
import bs58 from "bs58";
import { ed25519 } from "@noble/curves/ed25519.js";
import { Keypair, SystemProgram, Transaction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createMintToInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { MINT, toUnits } from "../lib/chain";
import { buildDonateTx, KIND } from "../lib/donateTx";
import { conn, keys, sendTx } from "../lib/server";
import { quietText } from "../lib/quietText";
import { isPublicId } from "../lib/publicTotals";
import { signInAs } from "./signin.mts";

const campaign = Number(process.argv[2]);
const BASE = process.argv[3] ?? "http://localhost:3201";
if (!campaign || isPublicId(campaign)) throw new Error("Pass a TEST campaign id (for example a zakat demo campaign), never a public one.");
const ok = (c: unknown, m: string) => { if (!c) throw new Error("FAIL: " + m); console.log("ok  " + m); };
const sign = (k: Keypair, text: string) => bs58.encode(ed25519.sign(new TextEncoder().encode(text), k.secretKey.slice(0, 32)));
const post = async (b: unknown) => { const r = await fetch(BASE + "/api/quiet", { method: "POST", body: JSON.stringify(b) }); return { status: r.status, ...(await r.json()) }; };

const giver = Keypair.generate(), other = Keypair.generate();
const ata = getAssociatedTokenAddressSync(MINT, giver.publicKey);
await sendTx(new Transaction().add(
  SystemProgram.transfer({ fromPubkey: keys.org.publicKey, toPubkey: giver.publicKey, lamports: 0.01e9 }),
  createAssociatedTokenAccountIdempotentInstruction(keys.org.publicKey, ata, giver.publicKey, MINT),
  createMintToInstruction(MINT, ata, keys.org.publicKey, toUnits(1).toNumber()),
), [keys.org]);
const sig = await sendTx(await buildDonateTx(conn, giver.publicKey, [{ campaignId: campaign, amount: 1 }], KIND.gift), [giver]);
ok(sig, "gave $1 to test campaign " + campaign);

ok((await post({ sig, address: giver.publicKey.toBase58(), signature: sign(other, quietText(sig)) })).status === 400, "another wallet's signature is refused");
ok((await post({ sig, address: other.publicKey.toBase58(), signature: sign(other, quietText(sig)) })).status === 400, "a wallet that did not give cannot mark it");
const m = await post({ sig, address: giver.publicKey.toBase58(), signature: sign(giver, quietText(sig)) });
ok(m.ok && m.gifts?.length === 1, "the giver's own signature marks it quiet " + (m.error ?? ""));
const list = await fetch(BASE + "/api/quiet").then((r) => r.json());
ok(list.quiet.includes(m.gifts[0]), "listed as quiet");

const anon = await fetch(`${BASE}/api/track/${sig}`).then((r) => r.json());
ok(anon.donor === "" && anon.parts[0].quiet && anon.parts[0].amount === 0 && /quietly/.test(anon.parts[0].steps[0].title), "tracking page hides the wallet and amount from others");
const g = await signInAs(BASE, giver);
const own = await fetch(`${BASE}/api/track/${sig}`, { headers: { cookie: g.cookie } }).then((r) => r.json());
ok(own.donor === giver.publicKey.toBase58() && own.parts[0].amount === 1, "the signed-in giver still sees their own gift");
console.log("ALL PASSED", sig);
