// The simulated provider's page posts here (only while no provider keys are set).
import { paymentsEnabled, simulatedPay } from "@/lib/payments/server";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!paymentsEnabled()) return Response.json({ error: "Card payments are not open here." }, { status: 404 });
  let b: { ref?: unknown; outcome?: unknown };
  try { b = await req.json(); } catch { return Response.json({ error: "Bad request" }, { status: 400 }); }
  const outcome = b.outcome === "pay" || b.outcome === "decline" || b.outcome === "cancel" ? b.outcome : null;
  if (typeof b.ref !== "string" || !outcome) return Response.json({ error: "Bad request" }, { status: 400 });
  try {
    return Response.json({ next: await simulatedPay(b.ref, outcome) });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 404 });
  }
}
