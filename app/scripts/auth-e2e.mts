// Sign-in and role checks end to end against a running server (default http://localhost:3201).
// Run: npx tsx scripts/auth-e2e.mts [baseUrl]
import { localKey, signInAs } from "./signin.mts";

const BASE = process.argv[2] ?? "http://localhost:3201";
const ok = (c: unknown, m: string) => {
  if (!c) throw new Error("FAIL: " + m);
  console.log("ok  " + m);
};
const post = async (path: string, body: unknown, cookie = "") => {
  const r = await fetch(BASE + path, { method: "POST", headers: cookie ? { cookie } : {}, body: JSON.stringify(body) });
  return { status: r.status, ...(await r.json()) };
};

const anon = await post("/api/orders", { action: "create", campaign: 1 });
ok(anon.status === 401, "no session: placing an order is refused (401)");

const donor = await signInAs(BASE, localKey("donor-2"));
ok(donor.roles.charity.length === 0 && donor.roles.signer.length === 0, "a donor wallet signs in with no roles");
const d = await post("/api/orders", { action: "create", campaign: 1 }, donor.cookie);
ok(d.status === 403, "donor session: placing an order is refused (403)");
const desk = await post("/api/orgs", { action: "approve", name: "Nobody" }, donor.cookie);
ok(desk.status === 403, "donor session: the verification desk is refused (403)");

const org = await signInAs(BASE, localKey("org"));
ok(org.roles.charity.includes(1), `charity wallet signs in, runs campaigns ${org.roles.charity.join(",")}`);
const o = await post("/api/orders", { action: "create", campaign: 1, supplier: 0, line: { item: "Hygiene kit", unit: "piece", qty: 0, unitPrice: 0 } }, org.cookie);
ok(o.status === 400, "charity session passes the role check (the empty order is then refused on its own merits)");

const signer = await signInAs(BASE, localKey("signer-1"));
ok(signer.roles.signer.includes(1), "a signer wallet is found on campaign 1");

const legacy = await post("/api/sign", { invoice: "x", signer: 0, action: "approve" });
ok(legacy.status === 400 && /own wallet/.test(legacy.error), "the server no longer signs for a signer index");

const bad = await post("/api/auth", { action: "verify", message: "hello", signature: "1111" });
ok(bad.status === 400, "a forged sign-in message is refused");
console.log("all passed");
