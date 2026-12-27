// Goods parcel proofs, end to end against a running site (default the local server on 3201):
// a throwaway giver pledges and ships, adds the fingerprint of a shipping receipt (only that wallet may),
// the charity's depot receives the parcel and adds its photo (only the charity may), the charity makes a
// hand-off code and a person confirms with it; the public card then shows all four proofs.
//   npx tsx --conditions=react-server --env-file=.env.local scripts/goods-proofs-e2e.mts [base-url]
import { createHash } from "node:crypto";
import { Keypair } from "@solana/web3.js";
import { keys } from "../lib/server";
import { signInAs } from "./signin.mts";

const BASE = process.argv[2] ?? "http://localhost:3201";
const ok = (c: unknown, m: string) => { if (!c) throw new Error("FAIL: " + m); console.log("ok  " + m); };
const json = async (path: string, b: unknown, cookie = "") => {
  const r = await fetch(BASE + path, { method: "POST", headers: cookie ? { cookie } : {}, body: JSON.stringify(b) });
  return { status: r.status, ...(await r.json()) };
};
const proof = async (code: string, which: string, bytes: Uint8Array, type: string, cookie = "") => {
  const f = new FormData();
  f.append("code", code); f.append("which", which); f.append("kind", "shipping");
  f.append("file", new File([bytes as BlobPart], which === "depot" ? "parcel.jpg" : "receipt.pdf", { type }));
  const r = await fetch(BASE + "/api/inkind/proof", { method: "POST", headers: cookie ? { cookie } : {}, body: f });
  return { status: r.status, ...(await r.json()) };
};

const giver = Keypair.generate(), other = Keypair.generate();
const view = await fetch(BASE + "/api/inkind").then((r) => r.json());
const need = view.needs.find((n: { target: number; received: number }) => n.target - n.received >= 2);
ok(need, `a need with room: ${need?.item} for campaign ${need?.campaign}`);
const p = await json("/api/inkind", { action: "pledge", address: giver.publicKey.toBase58(), campaign: need.campaign, item: need.item, qty: 1 });
const code = p.shipment?.code;
ok(code, "pledged " + (p.error ?? code));
ok((await json("/api/inkind", { action: "ship", address: giver.publicKey.toBase58(), code, tracking: "TEST-1" })).shipment, "shipped");

// the giver's own shipping receipt: signed in as that wallet only
const receipt = new TextEncoder().encode(`test shipping receipt ${code} ${Date.now()}`);
ok((await proof(code, "giver", receipt, "application/pdf")).status === 401, "a receipt needs the giver's sign-in");
const o = await signInAs(BASE, other);
ok((await proof(code, "giver", receipt, "application/pdf", o.cookie)).status === 403, "another wallet cannot add it");
const g = await signInAs(BASE, giver);
const gp = await proof(code, "giver", receipt, "application/pdf", g.cookie);
ok(gp.ok && gp.sha256 === createHash("sha256").update(receipt).digest("hex") && gp.proof?.memoTx, "the giver's receipt fingerprint is recorded and on Solana " + (gp.error ?? ""));
ok((await proof(code, "giver", receipt, "application/pdf", g.cookie)).status === 400, "only once");

// the depot (the charity that runs the sample campaign) receives it and adds the photo
const c = await signInAs(BASE, keys.org);
const photo = Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==", "base64");
ok((await proof(code, "depot", photo, "image/jpeg", c.cookie)).status === 400, "no photo before the parcel is received");
ok((await proof(code, "depot", photo, "image/jpeg", g.cookie)).status === 403, "the giver cannot add the depot photo");
const rc = await json("/api/inkind", { action: "receive", code, qty: 1, condition: "ok" }, c.cookie);
ok(rc.shipment?.status === "received" && rc.shipment?.memoTx, "the depot signed the receipt " + (rc.error ?? ""));
const dp = await proof(code, "depot", photo, "image/jpeg", c.cookie);
ok(dp.ok && dp.proof?.memoTx, "the depot photo is recorded and on Solana " + (dp.error ?? ""));
const img = await fetch(`${BASE}/api/inkind/proof?code=${code}`);
ok(img.ok && img.headers.get("content-type") === "image/jpeg", "the photo is served for the card");

// the last mile: the charity makes a hand-off code; the person who receives it confirms
const h = await json("/api/lastmile", { action: "create", refKind: "shipment", ref: code, expected: 1 }, c.cookie);
ok(h.handoff?.id && h.code, "hand-off code made " + (h.error ?? ""));
const cf = await json("/api/lastmile", { action: "confirm", id: h.handoff.id, code: h.code, count: 1, condition: "ok" });
ok(!cf.error, "the person confirmed with the code " + (cf.error ?? ""));
const hs = await fetch(`${BASE}/api/lastmile?ref=${code}`).then((r) => r.json());
ok(hs.handoffs?.[0]?.confirmations?.length === 1, "step 4 shows one confirmation for this parcel");

const pub = (await fetch(BASE + "/api/inkind").then((r) => r.json())).shipments.find((s: { code: string }) => s.code === code);
ok(pub.giverProof && pub.depotPhoto && pub.memoTx && !("donor" in pub), "the public card has all proofs and no donor address");
console.log("ALL PASSED", code);
