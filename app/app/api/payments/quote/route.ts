// Card payment test, step 1: the server fixes the terms the person then confirms.
import { limited } from "@/lib/ratelimit";
import { paymentsEnabled, quote } from "@/lib/payments/server";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!paymentsEnabled()) return Response.json({ error: "Card payments are not open here." }, { status: 404 });
  const rl = limited(req, "pay-quote", 20, 60);
  if (rl) return rl;
  let b: { slug?: unknown; purpose?: unknown; amount?: unknown; method?: unknown; mode?: unknown };
  try { b = await req.json(); } catch { return Response.json({ error: "Bad request" }, { status: 400 }); }
  try {
    return Response.json(await quote(b.slug, b.purpose, b.amount, b.method ?? "card", undefined, b.mode ?? "aed_only"));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
