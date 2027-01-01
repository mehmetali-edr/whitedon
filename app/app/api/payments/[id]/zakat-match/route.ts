// G (R02): count a guest AED test payment toward the practice (demo) zakat period. Both must be proven:
// this browser made the payment (the httpOnly owner cookie, which only reaches /api/payments) and the
// signed-in wallet holds the period (its session and a signature over the match record).
// Test money never reaches a personal period. lib/zakatLinkServer.
import { limited } from "@/lib/ratelimit";
import { ownerToken } from "@/lib/payments/owner";
import { paymentsEnabled } from "@/lib/payments/server";
import { sessionAddress } from "@/lib/auth";
import { matchDraft, matchGuest, matchStatus } from "@/lib/zakatLinkServer";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!paymentsEnabled()) return Response.json({ error: "Card payments are not open here." }, { status: 404 });
  const rl = limited(req, "pay-match", 20, 60);
  if (rl) return rl;
  const { id } = await ctx.params;
  const b = (await req.json().catch(() => null)) as { action?: unknown; wallet?: unknown; signature?: unknown; overpay?: unknown } | null;
  if (!b || typeof b !== "object") return Response.json({ error: "Bad request." }, { status: 400 });
  const owner = ownerToken(req.headers.get("cookie"));
  const session = sessionAddress(req);
  const input = { payment: id, wallet: typeof b.wallet === "string" ? b.wallet.slice(0, 44) : "", track: "demo", signature: typeof b.signature === "string" ? b.signature.slice(0, 120) : "", overpay: b.overpay === true };
  try {
    if (b.action === "status") return Response.json(await matchStatus(id, owner));
    if (b.action === "draft") return Response.json(await matchDraft(input, owner, session));
    if (b.action === "match") return Response.json({ match: await matchGuest(input, owner, session) });
    return Response.json({ error: "Unknown action" }, { status: 400 });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
