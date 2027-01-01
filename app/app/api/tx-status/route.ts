// R02: what happened to a signed transaction the page is still waiting on (public chain data only):
// landed, failed, expired (never landed and its blockhash can no longer land) or unknown.
import { conn } from "@/lib/server";
import { limited } from "@/lib/ratelimit";
import { pendingState } from "@/lib/zakatLink";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const rl = limited(req, "tx-status", 30, 60);
  if (rl) return rl;
  const q = new URL(req.url).searchParams;
  const sig = q.get("sig") ?? "";
  if (!/^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(sig)) return Response.json({ error: "No transaction signature." }, { status: 400 });
  const lv = Number(q.get("lastValid"));
  try {
    const st = (await conn.getSignatureStatuses([sig], { searchTransactionHistory: true })).value[0];
    // a finalized height past the blockhash limit: the transaction can no longer land
    const height = st ? null : await conn.getBlockHeight("finalized").catch(() => null);
    return Response.json({ state: pendingState(st ? { err: st.err } : null, height, Number.isSafeInteger(lv) && lv > 0 ? lv : undefined) });
  } catch {
    return Response.json({ state: "unknown" });
  }
}
