// Phone giving end to end against a running server (default http://localhost:3201):
// Blink GET → Solana Pay POST with a reference → a donor key signs and sends → status by reference.
// Run: npx tsx scripts/phone-e2e.mts [baseUrl]
import fs from "node:fs";
import { Connection, Keypair, Transaction } from "@solana/web3.js";
import cfg from "../lib/chain-config.json" with { type: "json" };

const BASE = process.argv[2] ?? "http://localhost:3201";
const donor = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync("../.keys/donor-2.json", "utf8"))));
const conn = new Connection(cfg.rpc, "confirmed");
const ok = (c: unknown, m: string) => {
  if (!c) throw new Error("FAIL: " + m);
  console.log("ok  " + m);
};

const meta = await fetch(`${BASE}/api/actions/give/earthquake-relief`).then((r) => r.json());
ok(meta.type === "action" && meta.links.actions.length === 4, "Blink GET has 4 actions");
const aj = await fetch(`${BASE}/actions.json`).then((r) => r.json());
ok(aj.rules?.[0]?.apiPath === "/api/actions/give/*", "actions.json maps /give/*");

const bad = await fetch(`${BASE}/api/actions/give/earthquake-relief?amount=0`, { method: "POST", body: JSON.stringify({ account: donor.publicKey.toBase58() }) });
ok(bad.status === 400, "amount 0 refused");

const blink = await fetch(`${BASE}/api/actions/give/earthquake-relief?amount=3`, { method: "POST", body: JSON.stringify({ account: donor.publicKey.toBase58() }) }).then((r) => r.json());
ok(typeof blink.transaction === "string", "Blink POST returns a transaction");

const reference = Keypair.generate().publicKey.toBase58();
const pay = await fetch(`${BASE}/api/pay/earthquake-relief?amount=2&reference=${reference}`, { method: "POST", body: JSON.stringify({ account: donor.publicKey.toBase58() }) }).then((r) => r.json());
ok(typeof pay.transaction === "string", "Solana Pay POST returns a transaction: " + pay.message);

const before = await fetch(`${BASE}/api/pay/status?reference=${reference}`).then((r) => r.json());
ok(before.status === "waiting", "status waiting before signing");

const tx = Transaction.from(Buffer.from(pay.transaction, "base64"));
ok(tx.feePayer?.equals(donor.publicKey), "fee payer is the donor");
tx.partialSign(donor);
const sig = await conn.sendRawTransaction(tx.serialize());
await conn.confirmTransaction(sig, "confirmed");
console.log("    sent", sig);

let st = { status: "waiting" } as { status: string; tx?: string };
for (let i = 0; i < 10 && st.status === "waiting"; i++) {
  await new Promise((r) => setTimeout(r, 2000));
  st = await fetch(`${BASE}/api/pay/status?reference=${reference}`).then((r) => r.json());
}
ok(st.status === "done" && st.tx === sig, "status finds the gift by reference");
console.log("all passed");
