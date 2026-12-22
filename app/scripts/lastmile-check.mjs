// Local check of the last-mile flow: sign in as the org key (SIWS), make a hand-off for a paid
// invoice, confirm once with the code and once with a donor wallet, then read it back.
// Usage: node scripts/lastmile-check.mjs [baseUrl]   (keys from ../.keys, never printed)
import fs from "node:fs";
import { createPrivateKey, sign as edSign } from "node:crypto";
import bs58 from "bs58";
import { Keypair } from "@solana/web3.js";

const base = process.argv[2] ?? "http://localhost:3201";
const kp = (n) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(new URL(`../../.keys/${n}.json`, import.meta.url)))));
const org = kp("org");
const donor = kp("donor-1");
const nacl = { sign: { detached: (msg, secret) => edSign(null, Buffer.from(msg), createPrivateKey({ key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), Buffer.from(secret.slice(0, 32))]), format: "der", type: "pkcs8" })) } };
const post = async (path, body, cookie) => {
  const r = await fetch(base + path, { method: "POST", headers: { "content-type": "application/json", origin: base, ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
  return { j: await r.json(), cookie: r.headers.get("set-cookie")?.split(";")[0] };
};

const ch = (await post("/api/auth", { action: "challenge", address: org.publicKey.toBase58() })).j;
const sig = bs58.encode(nacl.sign.detached(new TextEncoder().encode(ch.message), org.secretKey));
const v = await post("/api/auth", { action: "verify", message: ch.message, signature: sig });
console.log("signed in, charity campaigns:", v.j.roles?.charity?.length);
const state = await fetch(base + "/api/state").then((r) => r.json());
const used = new Set((await fetch(base + "/api/lastmile").then((r) => r.json())).handoffs.map((h) => h.ref));
const inv = state.invoices.find((i) => i.status === "paid" && v.j.roles.charity.includes(i.campaign) && !used.has(i.pda));
console.log("invoice:", inv?.description, inv?.campaign);
const made = (await post("/api/lastmile", { action: "create", refKind: "invoice", ref: inv.pda, expected: 3 }, v.cookie)).j;
if (made.error) throw new Error(made.error);
console.log("handoff", made.handoff.id, "tx", !!made.handoff.tx);
const bad = (await post("/api/lastmile", { action: "confirm", id: made.handoff.id, count: 1, code: "WRONGCODE" })).j;
console.log("wrong code ->", bad.error);
const c1 = (await post("/api/lastmile", { action: "confirm", id: made.handoff.id, count: 2, condition: "ok", code: made.code.toLowerCase() })).j;
console.log("code ->", c1.error ?? `${c1.confirmation.count} ${c1.confirmation.condition} tx ${!!c1.confirmation.tx}`);
const text = `WhiteDon last mile: I confirm receiving 1 × ${made.handoff.label} (damaged) at hand-off ${made.handoff.id}. This moves no funds.`;
const ws = bs58.encode(nacl.sign.detached(new TextEncoder().encode(text), donor.secretKey));
const c2 = (await post("/api/lastmile", { action: "confirm", id: made.handoff.id, count: 1, condition: "damaged", wallet: donor.publicKey.toBase58(), signature: ws })).j;
console.log("wallet ->", c2.error ?? `${c2.confirmation.count} ${c2.confirmation.condition} tx ${!!c2.confirmation.tx}`);
const over = (await post("/api/lastmile", { action: "confirm", id: made.handoff.id, count: 1, code: made.code })).j;
console.log("after full ->", over.error);
const anon = (await post("/api/lastmile", { action: "create", refKind: "invoice", ref: inv.pda, expected: 1 })).j;
console.log("create without sign-in ->", anon.error);
console.log("public view has codeHash:", JSON.stringify(await fetch(base + "/api/lastmile?id=" + made.handoff.id).then((r) => r.json())).includes("codeHash"));
console.log("confirm url:", `/confirm/${made.handoff.id}`);
