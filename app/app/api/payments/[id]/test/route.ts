// Preview-only test controls for a simulated payment: refunds, chargeback and the later steps.
import { paymentsEnabled, testControl } from "@/lib/payments/server";
import { ownerToken } from "@/lib/payments/owner";

export const dynamic = "force-dynamic";
const ACTIONS = ["refund", "refund_all", "chargeback", "settle", "allocate", "deliver"] as const;

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!paymentsEnabled()) return Response.json({ error: "Card payments are not open here." }, { status: 404 });
  const { id } = await ctx.params;
  let b: { action?: unknown; fils?: unknown };
  try { b = await req.json(); } catch { return Response.json({ error: "Bad request" }, { status: 400 }); }
  const action = ACTIONS.find((a) => a === b.action);
  if (!action) return Response.json({ error: "Unknown test control." }, { status: 400 });
  try {
    await testControl(id, action, Number(b.fils), ownerToken(req.headers.get("cookie")));
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: /Only the browser/.test((e as Error).message) ? 403 : 400 });
  }
}
