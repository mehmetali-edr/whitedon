// Card payment test, step 2: a confirmed quote becomes one payment and one provider order.
import { limited } from "@/lib/ratelimit";
import { ProviderDown, createPayment, paymentsEnabled } from "@/lib/payments/server";
import { newOwnerToken, ownerCookie, ownerHashOf, ownerToken } from "@/lib/payments/owner";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!paymentsEnabled()) return Response.json({ error: "Card payments are not open here." }, { status: 404 });
  const rl = limited(req, "pay-create", 10, 60);
  if (rl) return rl;
  let b: { quoteId?: unknown; useSimulated?: unknown };
  try { b = await req.json(); } catch { return Response.json({ error: "Bad request" }, { status: 400 }); }
  try {
    const url = new URL(req.url);
    const token = ownerToken(req.headers.get("cookie")) ?? newOwnerToken();
    const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
    const res = Response.json(await createPayment(b.quoteId, url.origin, ownerHashOf(token), undefined, b.useSimulated === true, ownerHashOf("ip|" + ip)));
    res.headers.append("Set-Cookie", ownerCookie(token, url.protocol === "https:"));
    return res;
  } catch (e) {
    if (e instanceof ProviderDown) return Response.json({ error: e.message, fallback: "simulated" }, { status: 503 });
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
