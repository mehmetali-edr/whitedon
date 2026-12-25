// Organization verification, server side. The demo's made-up organizations ship with the repo
// (lib/orgs-sample.json) and are marked "sample": no licence, no authority, never "verified".
// Real applications and approvals live in the store.
import "server-only";
import { createHash } from "node:crypto";
import sampleNames from "./orgs-sample.json";
import { CAMPAIGNS } from "./catalog";
import { CHAIN } from "./chain";
import { memoText } from "./memo";
import { anchorAs, checkWalletMemo } from "./memoServer";
import { keys, loadRegistry } from "./server";
import { store, update } from "./store";
import { DESK, applicationRecord, approvalRecord, type OrgRecord } from "./orgTypes";

const KEY = "orgs";
const sha = (t: string) => createHash("sha256").update(t).digest("hex");

/** Anything the server's own demo charity key stands for is a sample, whatever was signed for it. */
const asSample = (name: string): OrgRecord => ({ name, wallet: CHAIN.org, licenseNo: "", authority: "", status: "sample", appliedAt: 0, applyTx: "", signedWith: "demo" });

export async function listOrgs(): Promise<Record<string, OrgRecord>> {
  const out: Record<string, OrgRecord> = {};
  for (const o of Object.values((await store.get<Record<string, OrgRecord>>(KEY)) ?? {})) out[o.name] = o.signedWith === "demo" ? asSample(o.name) : o;
  for (const n of sampleNames) out[n] = asSample(n);
  return out;
}

/** Organizations that run a campaign here. */
export function knownOrgs() {
  loadRegistry();
  return [...new Set(CAMPAIGNS.map((c) => c.org))];
}

type AppIn = { name: string; wallet: string; licenseNo: string; authority: string };
function cleanApp(b: Partial<AppIn>): AppIn {
  const a = {
    name: String(b.name ?? "").trim().slice(0, 80),
    wallet: String(b.wallet ?? ""),
    licenseNo: String(b.licenseNo ?? "").trim().slice(0, 40),
    authority: String(b.authority ?? "").trim().slice(0, 80),
  };
  if (a.name.length < 3) throw new Error("Enter the organization's name.");
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a.wallet)) throw new Error("Connect the organization's wallet.");
  if (!/^[A-Za-z0-9./-]{3,40}$/.test(a.licenseNo)) throw new Error("Enter the licence or registration number (letters, digits, . / -).");
  if (a.authority.length < 3) throw new Error("Enter the authority that issued the licence.");
  return a;
}

/** The memo text the applicant's wallet must sign. */
export function applyMemo(b: Partial<AppIn>) {
  const a = cleanApp(b);
  return { memo: memoText("org-apply", sha(applicationRecord(a))), app: a };
}

async function save(rec: OrgRecord) {
  await update<Record<string, OrgRecord>>(KEY, {}, (m) => void (m[rec.name] = rec));
  return rec;
}

async function notVerified(name: string) {
  const status = (await listOrgs())[name]?.status;
  if (status === "sample") throw new Error("This name belongs to a sample organization of the demo. Use your organization's own name.");
  if (status === "verified") throw new Error("This organization is already verified.");
}

/** The applicant signed the memo in its own wallet; we read the transaction back from Solana. */
export async function apply(b: Partial<AppIn> & { sig?: unknown }) {
  const { memo, app } = applyMemo(b);
  await notVerified(app.name);
  await checkWalletMemo(b.sig, app.wallet, memo);
  return save({ ...app, status: "pending", appliedAt: Math.floor(Date.now() / 1000), applyTx: String(b.sig), signedWith: "wallet" });
}

/** Demo: the charity key that runs the devnet campaigns signs the application for a known org. */
export async function applyDemo(b: Partial<AppIn>) {
  if (!knownOrgs().includes(String(b.name))) throw new Error("Unknown organization.");
  const org = keys.org;
  const { memo, app } = applyMemo({ ...b, wallet: org.publicKey.toBase58() });
  await notVerified(app.name);
  const applyTx = await anchorAs(org, memo);
  return save({ ...app, status: "pending", appliedAt: Math.floor(Date.now() / 1000), applyTx, signedWith: "demo" });
}

/** The memo the desk's own wallet signs to approve an application. */
export async function approveMemo(name: string) {
  const o = (await listOrgs())[name];
  if (!o) throw new Error("No application from this organization.");
  if (o.status !== "pending") throw new Error(o.status === "sample" ? "A sample organization cannot be verified." : "Already verified.");
  return { memo: memoText("org-verified", sha(approvalRecord(o))), org: o };
}

/** The verification desk signed the approval in its own wallet; we read it back from Solana. No
 *  server key signs an approval. */
export async function approve(name: string, sig: unknown) {
  const { memo, org: o } = await approveMemo(name);
  await checkWalletMemo(sig, DESK, memo);
  return save({ ...o, status: "verified", verifiedAt: Math.floor(Date.now() / 1000), verifyTx: String(sig) });
}
