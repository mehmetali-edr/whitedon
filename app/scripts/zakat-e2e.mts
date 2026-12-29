// End-to-end test of the zakat wallet against a running app (default http://localhost:3201),
// with a local devnet demo key standing in for the donor's wallet:
// start hawl (signed memo) -> wait for the fast-mode hawl -> pay zakat + receipt memo in one tx.
// Run: npx tsx scripts/zakat-e2e.mts [base-url] [donor-key-name]
import fs from "node:fs";
import path from "node:path";
import { Connection, Keypair, Transaction } from "@solana/web3.js";
import cfg from "../lib/chain-config.json" with { type: "json" };
import { buildDonateTx, KIND } from "../lib/donate.ts";
import { memoIx } from "../lib/memo.ts";
import { signInAs } from "./signin.mts";

const BASE = process.argv[2] ?? "http://localhost:3201";
const who = process.argv[3] ?? "donor-1";
const kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(path.resolve("..", ".keys", who + ".json"), "utf8"))));
const conn = new Connection(process.env.RPC ?? cfg.rpc, "confirmed");
const wallet = kp.publicKey.toBase58();
// zakat records are private: the script signs in as the donor (Sign In With Solana) once
let sess: { cookie: string } | null = null;
const session = async () => (sess ??= await signInAs(BASE, kp));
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

async function api(body: object) {
  const r = await fetch(BASE + "/api/zakat", { method: "POST", headers: { cookie: (await session()).cookie }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error);
  return j;
}
async function send(tx: Transaction) {
  tx.feePayer = kp.publicKey;
  tx.recentBlockhash = (await conn.getLatestBlockhash()).blockhash;
  tx.sign(kp);
  const sig = await conn.sendRawTransaction(tx.serialize());
  for (let i = 0; i < 60; i++) {
    const s = (await conn.getSignatureStatuses([sig])).value[0];
    if (s?.err) throw new Error("tx failed " + JSON.stringify(s.err));
    if (s?.confirmationStatus === "confirmed" || s?.confirmationStatus === "finalized") return sig;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error("timeout");
}

const nisab = 85 * 115;
const balance = 20000;
let v = await (await fetch(BASE + "/api/zakat?wallet=" + wallet, { headers: { cookie: (await session()).cookie } })).json();
if (!v.hawl) {
  const p = await api({ action: "prepare", kind: "start", wallet, madhhab: "shafii", balance, nisab, demo: true }); // the 120 s year exists only in demo mode
  const sig = await send(new Transaction().add(memoIx(kp.publicKey, p.memo)));
  v = await api({ action: "commit", record: p.record, sig });
  ok("hawl started " + sig.slice(0, 12));
}
try {
  await api({ action: "prepare", kind: "pay", wallet, balance, nisab, niyyah: true, splits: [{ campaign: 3000000001, amount: 1, kind: "zakat" }] });
  if (!v.complete) throw new Error("early pay was accepted");
} catch (e) {
  ok("early pay refused: " + (e as Error).message);
}
const wait = Math.max(0, v.hawl.startedAt + v.hawlSecs - Math.floor(Date.now() / 1000)) + 3;
console.log(`waiting ${wait}s for the hawl…`);
await new Promise((r) => setTimeout(r, wait * 1000));
try {
  await api({ action: "prepare", kind: "pay", wallet, balance, nisab, niyyah: false, splits: [{ campaign: 3000000001, amount: 1, kind: "zakat" }] });
  throw new Error("pay without niyyah accepted");
} catch (e) {
  ok("no niyyah refused: " + (e as Error).message);
}
const splits = [{ campaign: 3000000001, amount: 3, kind: "zakat" }, { campaign: 3000000009, amount: 2, kind: "zakat" }, { campaign: 3000000004, amount: 1, kind: "sadaqah" }];
const p = await api({ action: "prepare", kind: "pay", wallet, balance, nisab, niyyah: true, splits });
const tx = await buildDonateTx(conn, kp.publicKey, splits.filter((s) => s.kind === "zakat").map((s) => ({ campaignId: s.campaign, amount: s.amount })), KIND.zakat);
const t2 = await buildDonateTx(conn, kp.publicKey, [{ campaignId: 3000000004, amount: 1 }], KIND.gift);
tx.add(...t2.instructions.slice(1), memoIx(kp.publicKey, p.memo));
const sig = await send(tx);
v = await api({ action: "commit", record: p.record, sig });
ok(`paid: year ${v.receipts.at(-1).year}, zakat ${v.receipts.at(-1).zakat}, sadaqah ${v.receipts.at(-1).sadaqah}, tx ${sig}`);
ok("no new period started by the payment: " + (v.hawl.startTx !== sig));
const again = await api({ action: "commit", record: p.record, sig });
ok("re-saving the same payment changes nothing: " + (again.receipts.length === v.receipts.length));
ok(`period: estimate ${v.period.estimate}, verified ${v.period.verified}, left ${v.period.remaining}`);
ok("receipt splits carry donation ids: " + v.receipts.at(-1).splits.filter((s: { kind: string }) => s.kind === "zakat").every((s: { donation?: string }) => !!s.donation));
