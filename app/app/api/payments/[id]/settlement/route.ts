// R03 A3: the owner confirms a new synthetic quote when the old one expired before the settlement.
import { paymentsEnabled, requote } from "@/lib/payments/server";
import { ownerToken } from "@/lib/payments/owner";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!paymentsEnabled()) return Response.json({ error: "Card payments are not open here." }, { status: 404 });
  const { id } = await ctx.params;
  const b = (await req.json().catch(() => ({}))) as { action?: unknown };
  if (b.action !== "requote") return Response.json({ error: "Unknown action." }, { status: 400 });
  try {
    await requote(id, ownerToken(req.headers.get("cookie")));
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
