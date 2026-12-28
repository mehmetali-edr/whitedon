// The giver's private tracking links: make one, list them, turn one off. Signed-in giver only.
import { sessionAddress } from "@/lib/auth";
import { limited } from "@/lib/ratelimit";
import { isAddress, track } from "@/lib/track";
import { createShare, listShares, revokeShare } from "@/lib/shareLinksServer";

export const dynamic = "force-dynamic";
// a cold chain read from the fallback RPC can take about 35 s (lib/rpcFailover.ts)
export const maxDuration = 60;

export async function GET(req: Request) {
  const who = sessionAddress(req);
  if (!who) return Response.json({ error: "Sign in with the wallet that gave." }, { status: 401 });
  return Response.json({ links: await listShares(who) });
}

export async function POST(req: Request) {
  const rl = limited(req, "share", 10, 60);
  if (rl) return rl;
  const who = sessionAddress(req);
  if (!who) return Response.json({ error: "Sign in with the wallet that gave." }, { status: 401 });
  let b: { receipt?: unknown; days?: unknown; action?: unknown; id?: unknown };
  try { b = await req.json(); } catch { return Response.json({ error: "Bad request" }, { status: 400 }); }
  if (b.action === "revoke") {
    if (typeof b.id !== "string") return Response.json({ error: "Bad request" }, { status: 400 });
    try { await revokeShare(who, b.id); } catch (e) { return Response.json({ error: (e as Error).message }, { status: 404 }); }
    return Response.json({ ok: true });
  }
  if (typeof b.receipt !== "string" || !isAddress(b.receipt)) return Response.json({ error: "Give the donation receipt address." }, { status: 400 });
  const t = await track(b.receipt);
  if (!t || !t.parts.some((p) => p.receipt === b.receipt)) return Response.json({ error: "Not a WhiteDon donation." }, { status: 404 });
  if (t.donor !== who) return Response.json({ error: "Only the wallet that gave can make a private link." }, { status: 403 });
  const s = await createShare(b.receipt, who, b.days);
  return Response.json({ ok: true, ...s });
}
