// R03 A2: a second attempt of the same donation, only after the last one was checked with the provider.
import { limited } from "@/lib/ratelimit";
import { ProviderDown, paymentsEnabled, retryPayment } from "@/lib/payments/server";
import { newOwnerToken, ownerCookie, ownerHashOf, ownerToken } from "@/lib/payments/owner";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!paymentsEnabled()) return Response.json({ error: "Card payments are not open here." }, { status: 404 });
  const rl = limited(req, "pay-retry", 10, 60);
  if (rl) return rl;
  const { id } = await ctx.params;
  const b = (await req.json().catch(() => ({}))) as { useSimulated?: unknown };
  const token = ownerToken(req.headers.get("cookie"));
  try {
    const url = new URL(req.url);
    const res = Response.json(await retryPayment(id, token, url.origin, ownerHashOf(token ?? newOwnerToken()), b.useSimulated === true));
    if (token) res.headers.append("Set-Cookie", ownerCookie(token, url.protocol === "https:"));
    return res;
  } catch (e) {
    if (e instanceof ProviderDown) return Response.json({ error: e.message, fallback: "simulated" }, { status: 503 });
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
