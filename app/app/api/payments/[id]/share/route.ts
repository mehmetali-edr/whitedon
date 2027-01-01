// B3: the owner makes or revokes receipt share links (separate from payment links).
import { createShare, listShares, paymentsEnabled, revokeShare } from "@/lib/payments/server";
import { ownerToken } from "@/lib/payments/owner";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!paymentsEnabled()) return Response.json({ error: "Card payments are not open here." }, { status: 404 });
  const { id } = await ctx.params;
  const owner = ownerToken(req.headers.get("cookie"));
  const b = (await req.json().catch(() => ({}))) as { action?: unknown; consent?: unknown; token?: unknown };
  try {
    if (b.action === "create") await createShare(id, owner, b.consent === true);
    else if (b.action === "revoke" && typeof b.token === "string") await revokeShare(id, owner, b.token);
    else if (b.action !== "list") return Response.json({ error: "Unknown action." }, { status: 400 });
    return Response.json({ shares: await listShares(id) });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
