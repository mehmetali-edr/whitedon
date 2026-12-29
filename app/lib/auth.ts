// Sign in with Solana, server side. No accounts and no passwords: the wallet signs a short message
// (with a nonce the server made and an expiry), the server checks the ed25519 signature and sets an
// httpOnly session cookie holding the address, signed with a server secret. Roles are not stored in
// the cookie; they are read from Solana and the verified-organisation record on every request.
import "server-only";
import { createHash, createHmac, createPublicKey, randomBytes, timingSafeEqual, verify } from "node:crypto";
import bs58 from "bs58";
import { PublicKey } from "@solana/web3.js";
import { CHAIN } from "./chain";
import { metaById } from "./catalog";
import { listOrgs } from "./orgs";
import { getState, loadKey, loadRegistry } from "./server";
import { NO_ROLES, parseSiws, siwsMessage, type Roles } from "./siws";

const COOKIE = "wd_session";
const SESSION_HOURS = 8;
const NONCE_MINUTES = 10;

let secret: Buffer | null = null;
/** SESSION_SECRET when set; otherwise derived from the (already secret) org key, so no new env var is needed. */
function key() {
  if (secret) return secret;
  if (process.env.SESSION_SECRET) {
    secret = Buffer.from(process.env.SESSION_SECRET);
  } else {
    try {
      secret = createHash("sha256").update("whitedon-session:").update(loadKey("org").secretKey).digest();
    } catch {
      throw new Error("Wallet sign-in is unavailable. The server administrator must configure SESSION_SECRET.");
    }
  }
  return secret;
}
const mac = (s: string) => createHmac("sha256", key()).update(s).digest("base64url");
const hmacHex = (s: string) => createHmac("sha256", key()).update(s).digest("hex").slice(0, 16);
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export function validAddress(a: unknown): a is string {
  try {
    return typeof a === "string" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a) && PublicKey.isOnCurve(new PublicKey(a).toBytes());
  } catch {
    return false;
  }
}

/** The message for this wallet to sign. The nonce carries its own MAC, so the server keeps no state. */
export function challenge(address: string, origin: string) {
  const now = new Date();
  const exp = new Date(now.getTime() + NONCE_MINUTES * 60_000);
  // Sign-In With Solana nonces must be alphanumeric (wallets such as Phantom refuse others):
  // 16 random hex characters, then 16 of their MAC.
  const r = randomBytes(8).toString("hex");
  const nonce = r + hmacHex(`${r}|${address}|${exp.toISOString()}`);
  const u = new URL(origin);
  const fields = { domain: u.host, address, uri: u.origin, nonce, issuedAt: now.toISOString(), expiresAt: exp.toISOString() };
  return { message: siwsMessage(fields), fields };
}

const SPKI = Buffer.from("302a300506032b6570032100", "hex");
export function ed25519Ok(address: string, message: string, signature: Uint8Array) {
  try {
    const pub = createPublicKey({ key: Buffer.concat([SPKI, Buffer.from(new PublicKey(address).toBytes())]), format: "der", type: "spki" });
    return verify(null, Buffer.from(message, "utf8"), pub, Buffer.from(signature));
  } catch {
    return false;
  }
}

/** Checks a signed challenge and returns the session cookie for it. */
export function signIn(message: string, signature: string, origin: string) {
  const f = parseSiws(message);
  if (!f || !validAddress(f.address)) throw new Error("This is not a WhiteDon sign-in message.");
  const u = new URL(origin);
  if (f.domain !== u.host || f.uri !== u.origin) throw new Error("This sign-in message was made for another site.");
  if (Date.parse(f.expiresAt) < Date.now()) throw new Error("The sign-in message expired. Try again.");
  const r = f.nonce.slice(0, 16), m = f.nonce.slice(16);
  // Wallets may re-format the expiry; compare the instant, then check the nonce MAC against our own ISO form.
  const expIso = new Date(f.expiresAt).toISOString();
  if (f.nonce.length !== 32 || !same(m, hmacHex(`${r}|${f.address}|${expIso}`))) throw new Error("Unknown sign-in nonce.");
  let sig: Uint8Array;
  try {
    // base58 (what our pages send); base64 is accepted as a fallback for other clients.
    sig = /^[1-9A-HJ-NP-Za-km-z]+$/.test(signature) ? bs58.decode(signature) : Buffer.from(signature, "base64");
  } catch {
    throw new Error("Bad signature encoding.");
  }
  if (sig.length !== 64 || !ed25519Ok(f.address, message, sig)) throw new Error("The signature does not match this wallet.");
  const exp = Date.now() + SESSION_HOURS * 3600_000;
  const value = `${f.address}.${exp}.${mac(`${f.address}|${exp}`)}`;
  const secure = u.protocol === "https:" ? "; Secure" : "";
  return { address: f.address, cookie: `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_HOURS * 3600}${secure}` };
}

export const signOutCookie = () => `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;

/** The signed-in wallet of this request, or null. */
export function sessionAddress(req: Request): string | null {
  const raw = (req.headers.get("cookie") ?? "").split(/;\s*/).find((c) => c.startsWith(COOKIE + "="));
  if (!raw) return null;
  const [address, exp, m] = raw.slice(COOKIE.length + 1).split(".");
  if (!address || !exp || !m || Number(exp) < Date.now()) return null;
  return same(m, mac(`${address}|${exp}`)) ? address : null;
}

/** What this wallet may do: read from the campaigns on Solana and the verified-organisation record. */
export async function rolesOf(address: string | null): Promise<Roles> {
  if (!address) return NO_ROLES;
  loadRegistry();
  const [state, orgs] = await Promise.all([getState(), listOrgs()]);
  const myOrgs = new Set(Object.values(orgs).filter((o) => (o.status === "verified" || o.status === "sample") && o.wallet === address).map((o) => o.name));
  const charity = state.campaigns.filter((c) => c.authority === address || (metaById(c.id) && myOrgs.has(metaById(c.id)!.org))).map((c) => c.id);
  const signer = state.campaigns.filter((c) => c.signers.includes(address)).map((c) => c.id);
  // The verification desk is the on-chain Config admin: its own key, separate from the AI Auditor
  // and never held by this server.
  const verified = Object.values(orgs).filter((o) => o.status === "verified" && o.wallet === address).map((o) => o.name);
  return { charity, signer, orgs: verified, desk: address === (state.registry?.desk ?? CHAIN.desk) };
}

type Need = { kind: "charity" | "signer"; campaign: number } | { kind: "desk" } | { kind: "verified-org" };
/** Null when the signed-in wallet holds the role; otherwise a 401/403 response to return. */
export async function requireRole(req: Request, need: Need): Promise<Response | null> {
  const address = sessionAddress(req);
  if (!address) return Response.json({ error: "Sign in with the wallet that holds this role first.", auth: "signin" }, { status: 401 });
  const r = await rolesOf(address);
  const ok =
    need.kind === "desk" ? r.desk : need.kind === "verified-org" ? r.orgs.length > 0 : need.kind === "charity" ? r.charity.includes(need.campaign) : r.signer.includes(need.campaign);
  if (ok) return null;
  const what = need.kind === "desk" ? "the verification desk" : need.kind === "signer" ? `a signer of campaign #${need.campaign}` : need.kind === "charity" ? `the charity that runs campaign #${need.campaign}` : "the wallet of an organization the desk verified";
  return Response.json({ error: `The signed-in wallet is not ${what}. Connect the authorised wallet, or try the role in the sandbox.`, auth: "role" }, { status: 403 });
}
