// Card payment test, step 2: a confirmed quote becomes one payment and one provider order.
import { limited } from "@/lib/ratelimit";
import { createPayment, paymentsEnabled } from "@/lib/payments/server";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!paymentsEnabled()) return Response.json({ error: "Card payments are not open here." }, { status: 404 });
  const rl = limited(req, "pay-create", 10, 60);
  if (rl) return rl;
  let b: { quoteId?: unknown };
  try { b = await req.json(); } catch { return Response.json({ error: "Bad request" }, { status: 400 }); }
  try {
    return Response.json(await createPayment(b.quoteId, new URL(req.url).origin));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
