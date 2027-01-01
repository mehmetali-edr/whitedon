// Zakat wallet API: GET the hawl and receipts for a wallet; POST prepare (record + memo to sign)
// or commit (the donor's wallet signed it; checked on Solana). See lib/hawl.ts.
// Private: declared wealth, nisab, school and receipts are answered only to the wallet's owner,
// signed in with that wallet (Sign In With Solana).
import { classifyDirect, commit, fastForward, hawlView, personOf, prepare, zakatState } from "@/lib/hawl";
import { limited } from "@/lib/ratelimit";
import { sessionAddress } from "@/lib/auth";
import { SCHEMAS, body } from "@/lib/validate";
import { linkPrepare, linkRecheck, linkReview, withGuest } from "@/lib/zakatLinkServer";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const wallet = q.get("wallet") ?? "";
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet)) return Response.json({ error: "Invalid wallet" }, { status: 400 });
  const deny = ownerOnly(req, wallet);
  if (deny) return deny;
  // ?classify=pda,pda: what the transactions of zakat gifts no receipt names were (campaign page, demo, ...)
  const cl = q.get("classify");
  if (cl !== null) {
    const pdas = cl.split(",").filter((x) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(x));
    return Response.json({ classes: await classifyDirect(wallet, pdas) });
  }
  const person = personOf(q.get("person"));
  // the practice track also shows guest test payments counted toward it (lib/zakatLinkServer)
  return Response.json(await withGuest(hawlView(await zakatState(wallet, person)), wallet, person));
}

/** Null when the request is signed in as this wallet; otherwise 401 (no session) or 403 (another wallet). */
function ownerOnly(req: Request, wallet: string) {
  const me = sessionAddress(req);
  if (!me) return Response.json({ error: "Your zakat records are private. Sign in with this wallet first.", auth: "signin" }, { status: 401 });
  if (me !== wallet) return Response.json({ error: "These zakat records belong to another wallet." }, { status: 403 });
  return null;
}

export async function POST(req: Request) {
  const rl = limited(req, "zakat", 20, 60);
  if (rl) return rl;
  const b = await body(req, SCHEMAS.zakat);
  if (b instanceof Response) return b;
  // a commit names its wallet inside the signed record; every other action names it directly
  const deny = ownerOnly(req, String(b.action === "commit" ? (b as { record?: { wallet?: unknown } }).record?.wallet ?? "" : b.wallet ?? ""));
  if (deny) return deny;
  try {
    if (b.action === "prepare") return Response.json(await prepare(b));
    if (b.action === "commit") return Response.json(await commit(b));
    // R02: a payment on /zakat/pay, tied to a person and a period only as the giver chose
    if (b.action === "link-review") return Response.json(await linkReview(b));
    if (b.action === "link-prepare") return Response.json(await linkPrepare(b));
    if (b.action === "link-recheck") return Response.json(await linkRecheck(b));
    if (b.action === "demo-forward") return Response.json(await fastForward(String(b.wallet ?? ""), personOf((b as { person?: unknown }).person)));
    return Response.json({ error: "Unknown action" }, { status: 400 });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
