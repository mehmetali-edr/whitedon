// The simulated provider's page posts here (only while no provider keys are set).
import { paymentsEnabled, simView, simulatedPay } from "@/lib/payments/server";
import type { SimOutcome } from "@/lib/payments/model";
import { ownerToken } from "@/lib/payments/owner";

const OUTCOMES: SimOutcome[] = ["pay", "decline", "cancel", "approve", "expire"];

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!paymentsEnabled()) return Response.json({ error: "Card payments are not open here." }, { status: 404 });
  let b: { ref?: unknown; outcome?: unknown };
  try { b = await req.json(); } catch { return Response.json({ error: "Bad request" }, { status: 400 }); }
  const outcome = OUTCOMES.find((x) => x === b.outcome) ?? null;
  if (typeof b.ref !== "string" || !outcome) return Response.json({ error: "Bad request" }, { status: 400 });
  try {
    return Response.json({ next: await simulatedPay(b.ref, outcome, ownerToken(req.headers.get("cookie"))) });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 404 });
  }
}

/** The simulated page reads its order here: method, amount, state and expiry only. */
export async function GET(req: Request) {
  if (!paymentsEnabled()) return Response.json({ error: "Card payments are not open here." }, { status: 404 });
  const ref = new URL(req.url).searchParams.get("ref") ?? "";
  if (!/^SIM-[A-Za-z0-9_-]{12}$/.test(ref)) return Response.json({ error: "Bad request" }, { status: 400 });
  const v = await simView(ref);
  return v ? Response.json(v) : Response.json({ error: "No such simulated order." }, { status: 404 });
}
