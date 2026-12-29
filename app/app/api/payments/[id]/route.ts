// One card payment: its record, after checking the order with the provider when it is not settled yet.
// Opening this (or the return page) never marks anything paid by itself: only the provider's order does.
import { limited } from "@/lib/ratelimit";
import { paymentsEnabled, readPayment, testControls, verify } from "@/lib/payments/server";
import { amounts, methodOf, steps } from "@/lib/payments/model";
import { isOwner, ownerToken } from "@/lib/payments/owner";

export const dynamic = "force-dynamic";

const OPEN = new Set(["pending", "unknown", "succeeded", "refunded_partial"]);

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!paymentsEnabled()) return Response.json({ error: "Card payments are not open here." }, { status: 404 });
  const rl = limited(req, "pay-read", 60, 60);
  if (rl) return rl;
  const { id } = await ctx.params;
  const owner = ownerToken(req.headers.get("cookie"));
  let r = await readPayment(id);
  if (!r) return Response.json({ error: "No such test payment." }, { status: 404 });
  const from = new URL(req.url).searchParams.get("from") === "return" ? "return" : "poll";
  if (OPEN.has(r.state)) {
    try { r = (await verify(id, from)) ?? r; } catch (e) { return Response.json({ ...view(r, owner), checkError: (e as Error).message }); }
  }
  return Response.json(view(r, owner));
}

function view(r: NonNullable<Awaited<ReturnType<typeof readPayment>>>, owner: string | null) {
  const mine = isOwner(r, owner);
  // a waiting simulated payment can be picked up again where it was: the same order, never a second one
  const resumeUrl = mine && r.provider === "simulated" && r.state === "pending" && r.providerOrder ? `/pay-card/simulated/${r.providerOrder}` : null;
  return { id: r.id, provider: r.provider, method: methodOf(r.terms), resumeUrl, state: r.state, review: r.review, reason: r.reason, receiptNo: r.receiptNo, paidAt: r.paidAt, terms: r.terms, amounts: amounts(r), steps: steps(r), events: r.events, createdAt: r.createdAt, testControls: testControls() && (r.provider === "simulated" || r.provider === "tap") && mine, refundControls: r.provider === "simulated", mine };
}
