// Zakat wallet API: GET the hawl and receipts for a wallet; POST prepare (record + memo to sign)
// or commit (the donor's wallet signed it; checked on Solana). See lib/hawl.ts.
import { commit, fastForward, hawlView, personOf, prepare, zakatState } from "@/lib/hawl";
import { limited } from "@/lib/ratelimit";
import { SCHEMAS, body } from "@/lib/validate";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const wallet = q.get("wallet") ?? "";
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet)) return Response.json({ error: "Invalid wallet" }, { status: 400 });
  return Response.json(hawlView(await zakatState(wallet, personOf(q.get("person")))));
}

export async function POST(req: Request) {
  const rl = limited(req, "zakat", 20, 60);
  if (rl) return rl;
  const b = await body(req, SCHEMAS.zakat);
  if (b instanceof Response) return b;
  try {
    if (b.action === "prepare") return Response.json(await prepare(b));
    if (b.action === "commit") return Response.json(await commit(b));
    if (b.action === "demo-forward") return Response.json(await fastForward(String(b.wallet ?? ""), personOf((b as { person?: unknown }).person)));
    return Response.json({ error: "Unknown action" }, { status: 400 });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
