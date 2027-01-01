// One card payment: its record, after checking the order with the provider when it is not settled yet.
// Opening this (or the return page) never marks anything paid by itself: only the provider's order does.
import { limited } from "@/lib/ratelimit";
import { paymentsEnabled, readPayment, testControls, verify } from "@/lib/payments/server";
import { amounts, methodOf, steps } from "@/lib/payments/model";
import { isOwner, ownerToken } from "@/lib/payments/owner";
import { PARTNER_LABEL, timeline, type Settlement } from "@/lib/settlement/model";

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
    try { r = (await verify(id, from)) ?? r; } catch (e) { return Response.json({ ...(await view(r, owner)), checkError: (e as Error).message }); }
  }
  return Response.json(await view(r, owner));
}

type Rec = NonNullable<Awaited<ReturnType<typeof readPayment>>>;

/** The campaign's own steps on chain (campaign-level evidence, never "this gift reached this person"). */
async function campaignEvidence(campaign: number) {
  try {
    const { getState } = await import("@/lib/server");
    const s = await getState();
    const c = s.campaigns.find((x) => x.id === campaign);
    const inv = s.invoices.filter((i) => i.campaign === campaign);
    const last = <T,>(xs: T[], at: (x: T) => number) => xs.sort((a, b) => at(b) - at(a))[0];
    const approved = last(inv.filter((i) => i.status === "paid" || (c && i.approvals.length >= c.threshold)), (i) => i.time);
    const paid = last(inv.filter((i) => i.status === "paid"), (i) => i.time);
    const del = last(inv.flatMap((i) => i.deliveries ?? []), (d) => d.at);
    return { invoiceApproved: approved ? { at: approved.time, ref: `invoice #${approved.index}` } : null, supplierPaid: paid ? { at: paid.time, ref: `invoice #${paid.index} paid` } : null, delivered: del ? { at: del.at, ref: `delivery record ${del.pda.slice(0, 6)}…` } : null };
  } catch {
    return {};
  }
}

async function view(r: Rec, owner: string | null) {
  const mine = isOwner(r, owner);
  // a waiting simulated payment can be picked up again where it was: the same order, never a second one
  const resumeUrl = mine && r.provider === "simulated" && r.state === "pending" && r.providerOrder ? `/pay-card/simulated/${r.providerOrder}` : null;
  const mode = r.terms.mode ?? "aed_only";
  let settlement: Settlement | null = null;
  if (mode === "settlement_sim" && r.intent) {
    const { readSettlement } = await import("@/lib/settlement/server");
    settlement = await readSettlement(r.intent);
  }
  // R03 A7: the link between this AED record and the vault gift is shown only to the browser that owns it
  const sim = mode === "settlement_sim" ? (mine ? {
    label: PARTNER_LABEL,
    state: settlement?.state ?? (r.duplicateOf ? "needs_review" : "planned"),
    blocked: settlement?.blocked ?? null,
    review: settlement?.review ?? (r.duplicateOf ? `possible duplicate of another attempt of this donation: kept for review, never funded` : null),
    quote: settlement?.quote ?? r.settleQuote ?? null,
    sig: settlement?.verified?.sig ?? null,
    donation: settlement?.verified?.donation ?? null,
    partner: settlement?.partner ?? null,
    program: settlement?.program ?? null,
    attempts: settlement?.attempts.map((a) => ({ sig: a.sig, outcome: a.outcome ?? null, at: a.at })) ?? [],
    events: settlement?.events ?? [],
    bank: settlement?.bank ?? [],
  } : { label: PARTNER_LABEL }) : null;
  return {
    id: r.id, provider: r.provider, method: methodOf(r.terms), resumeUrl, state: r.state, review: r.review, reason: r.reason, receiptNo: r.receiptNo, paidAt: r.paidAt, terms: r.terms, amounts: amounts(r), steps: steps(r), events: r.events, createdAt: r.createdAt,
    testControls: testControls() && (r.provider === "simulated" || r.provider === "tap") && mine, refundControls: r.provider === "simulated", mine,
    mode, settlement: sim, duplicateOf: mine ? r.duplicateOf ?? null : null, canRetry: mine && !!r.intent && (r.state === "failed" || r.state === "cancelled"),
    timeline: timeline(r, mine ? settlement : null, await campaignEvidence(r.terms.campaign)),
  };
}
