// Asks a running site for an unsigned gift to every showcase campaign and simulates it on devnet.
// Nothing is signed or sent.  npx tsx scripts/check-gifts.mts https://preview-url <donor address>
import { Connection, Transaction } from "@solana/web3.js";
import { ARCHIVE, CAMPAIGNS } from "../lib/catalog.ts";

const [site, account] = process.argv.slice(2);
const conn = new Connection("https://api.devnet.solana.com", "confirmed");
const ask = (slug: string) => fetch(`${site}/api/pay/${slug}?amount=5`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ account }) }).then((r) => r.json());
let bad = 0;
for (const m of CAMPAIGNS) {
  const j = await ask(m.slug);
  if (!j.transaction) { bad++; console.log("FAIL", m.slug, j); continue; }
  const r = await conn.simulateTransaction(Transaction.from(Buffer.from(j.transaction, "base64")));
  if (r.value.err) bad++;
  console.log(r.value.err ? "FAIL" : "ok", m.slug, r.value.err ? JSON.stringify(r.value.err) + " " + r.value.logs?.slice(-3).join(" | ") : "simulates");
}
for (const m of ARCHIVE.slice(0, 2)) {
  const j = await ask(m.slug);
  if (j.transaction) bad++;
  console.log(j.transaction ? "FAIL archive takes gifts" : "ok refused", m.slug, j.message ?? j.error);
}
process.exit(bad ? 1 : 0);
