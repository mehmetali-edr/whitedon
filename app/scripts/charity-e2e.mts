// A verified organization opens a campaign from its own wallet, end to end, with throwaway keys.
// LOCAL server only: it writes a made-up approval into the local file store (never the real desk's
// approval, never the shared store). The campaign itself is a real one on devnet, titled as a test run.
// Run next start -p 3201 first, then: npx tsx --conditions=react-server --env-file=.env.local scripts/charity-e2e.mts
import fs from "node:fs";
import { Keypair, SystemProgram, Transaction } from "@solana/web3.js";
import { campaignPda, rulesPda } from "../lib/chain";
import { conn, keys, programAs, sendTx } from "../lib/server";
import { signInAs, localKey } from "./signin.mts";

const BASE = "http://localhost:3201";
if (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL) throw new Error("This script needs the local file store.");
const ok = (c: unknown, m: string) => { if (!c) throw new Error("FAIL: " + m); console.log("ok  " + m); };
const post = async (body: unknown, cookie = "", path = "/api/campaign-agent") => {
  const r = await fetch(BASE + path, { method: "POST", headers: cookie ? { cookie } : {}, body: JSON.stringify(body) });
  return { status: r.status, ...(await r.json()) };
};
const org = Keypair.generate(), stranger = Keypair.generate(), s0 = Keypair.generate(), s2 = Keypair.generate(), ind = localKey("showcase-independent");
const A = (k: Keypair) => k.publicKey.toBase58();
const NAME = `Throwaway test organization ${A(org).slice(0, 4)}`;
const F = ".data/store/orgs.json";
const before = fs.existsSync(F) ? fs.readFileSync(F, "utf8") : null;
const setOrg = (status: string) => fs.writeFileSync(F, JSON.stringify({ ...(before ? JSON.parse(before) : {}), [NAME]: { name: NAME, wallet: A(org), licenseNo: "TEST-0", authority: "Local test only", status, appliedAt: 1, applyTx: "local", signedWith: "wallet" } }));
const draft = { title: `Test run ${A(org).slice(0, 4)}: winter coats`, category: 0, urgent: false, goalUsd: 500, location: "Kestovar (fictional)", blurb: "A test campaign opened by a throwaway key." };
const good = { action: "build", draft, signers: [A(s0), A(ind), A(s2)], independent: A(ind) };
try {
  await sendTx(new Transaction().add(SystemProgram.transfer({ fromPubkey: keys.org.publicKey, toPubkey: org.publicKey, lamports: 20_000_000 })), [keys.org]);
  ok((await post(good)).status === 401, "no session: refused (401)");
  const st = await signInAs(BASE, stranger);
  ok((await post(good, st.cookie)).status === 403, "a wallet with no organization: refused (403)");
  setOrg("pending");
  const me = await signInAs(BASE, org);
  ok(me.roles.orgs.length === 0 && (await post(good, me.cookie)).status === 403, "a pending organization: refused (403)");
  setOrg("verified");
  const sample = await signInAs(BASE, keys.org);
  ok(sample.roles.orgs.length === 0 && (await post(good, sample.cookie)).status === 403, "the samples' server key is not a verified organization: refused (403)");
  for (const [signers, independent, re] of [
    [[A(s0), A(ind), A(s0)], A(ind), /different wallet/], [[A(s0), A(ind), A(org)], A(ind), /own wallet/],
    [[A(s0), A(s2), A(stranger)], A(s0), /not in the registry/], [[A(s0), A(ind), "abc"], A(ind), /not a valid/],
  ] as [string[], string, RegExp][]) {
    const r = await post({ ...good, signers, independent }, me.cookie);
    ok(r.status === 400 && re.test(r.error), `bad signers refused: ${r.error}`);
  }
  const b = await post(good, me.cookie);
  ok(b.transaction, `unsigned transaction for campaign ${b.id} ${b.error ?? ""}`);
  const tx = Transaction.from(Buffer.from(b.transaction, "base64"));
  ok(tx.signatures.length === 1 && tx.signatures[0].publicKey.equals(org.publicKey) && !tx.signatures[0].signature, "it needs one signature, the organization's own, and carries none");
  ok((await post({ action: "record", id: b.id, words: draft }, me.cookie)).status === 400, "nothing is recorded before the campaign is on Solana");
  tx.partialSign(org);
  const sig = await conn.sendRawTransaction(tx.serialize());
  await conn.confirmTransaction(sig, "confirmed");
  console.log("    tx", sig);
  const c = await programAs(org).account.campaign.fetch(campaignPda(b.id));
  ok(c.authority.equals(org.publicKey) && c.signers.map(String).join() === good.signers.join() && c.threshold === 2, "on Solana: the organization is the authority, with its own three signers, 2 of 3");
  const rec = await post({ action: "record", id: b.id, words: draft }, me.cookie);
  ok(rec.meta?.org === NAME && rec.meta.title === draft.title, `recorded as ${rec.meta?.slug ?? rec.error}`);
  const state = await fetch(BASE + "/api/state").then((r) => r.json());
  ok(state.extra.some((m: { id: number }) => m.id === b.id), "the site knows the campaign");
  ok((await fetch(BASE + "/campaign/" + rec.meta.slug)).status === 200, "its page opens");
  const p = programAs(ind);
  await p.methods.acceptSeat().accounts({ independent: ind.publicKey, campaign: campaignPda(b.id), rules: rulesPda(campaignPda(b.id)) }).rpc();
  ok((await p.account.rules.fetch(rulesPda(campaignPda(b.id)))).accepted, "the independent signer accepted the seat with its own key");
  console.log("all passed; slug", rec.meta.slug);
} finally {
  if (before === null) fs.rmSync(F, { force: true }); else fs.writeFileSync(F, before);
}
process.exit(0);
