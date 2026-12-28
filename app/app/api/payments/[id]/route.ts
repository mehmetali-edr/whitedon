// One card payment: its record, after checking the order with the provider when it is not settled yet.
// Opening this (or the return page) never marks anything paid by itself: only the provider's order does.
import { limited } from "@/lib/ratelimit";
import { paymentsEnabled, readPayment, testControls, verify } from "@/lib/payments/server";
import { amounts, steps } from "@/lib/payments/model";

export const dynamic = "force-dynamic";

const OPEN = new Set(["pending", "unknown", "succeeded", "refunded_partial"]);

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!paymentsEnabled()) return Response.json({ error: "Card payments are not open here." }, { status: 404 });
  const rl = limited(req, "pay-read", 60, 60);
  if (rl) return rl;
  const { id } = await ctx.params;
  let r = await readPayment(id);
  if (!r) return Response.json({ error: "No such test payment." }, { status: 404 });
  const from = new URL(req.url).searchParams.get("from") === "return" ? "return" : "poll";
  if (OPEN.has(r.state)) {
    try { r = (await verify(id, from)) ?? r; } catch (e) { return Response.json({ ...view(r), checkError: (e as Error).message }); }
  }
  return Response.json(view(r));
}

function view(r: NonNullable<Awaited<ReturnType<typeof readPayment>>>) {
  return { id: r.id, provider: r.provider, state: r.state, review: r.review, receiptNo: r.receiptNo, paidAt: r.paidAt, terms: r.terms, amounts: amounts(r), steps: steps(r), events: r.events, createdAt: r.createdAt, testControls: testControls() && r.provider === "simulated" };
}
