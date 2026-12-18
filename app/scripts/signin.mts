// Sign in with Solana from a script: signs the server's challenge with a local devnet key and
// returns the session cookie. Used by the e2e scripts. Keys come from ../.keys (never committed).
import fs from "node:fs";
import bs58 from "bs58";
import { Keypair } from "@solana/web3.js";
import { ed25519 } from "@noble/curves/ed25519.js";

export const localKey = (name: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(`../.keys/${name}.json`, "utf8"))));

export async function signInAs(base: string, k: Keypair) {
  const c = await fetch(base + "/api/auth", { method: "POST", body: JSON.stringify({ action: "challenge", address: k.publicKey.toBase58() }) }).then((r) => r.json());
  if (c.error) throw new Error(c.error);
  const signature = bs58.encode(ed25519.sign(new TextEncoder().encode(c.message), k.secretKey.slice(0, 32)));
  const r = await fetch(base + "/api/auth", { method: "POST", body: JSON.stringify({ action: "verify", message: c.message, signature }) });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return { cookie: (r.headers.get("set-cookie") ?? "").split(";")[0], roles: j.roles };
}
