// Eligibility reviews and disputes for zakat campaigns.
// GET: every record (public; no recipient data is ever stored here).
// POST { kind: "review" | "dispute" | "resolve", campaign, ... }: only the charity that runs the campaign.
import { requireRole, sessionAddress } from "@/lib/auth";
import { programError } from "@/lib/errors";
import { limited } from "@/lib/ratelimit";
import { getState } from "@/lib/server";
import { SCHEMAS, body } from "@/lib/validate";
import { zakatEligible } from "@/lib/zakat";
import { addDispute, addReview, readBook, resolveDispute } from "@/lib/zakatReviews";

// a cold read from the public fallback RPC takes about 35 s (lib/rpcFailover.ts)
export const maxDuration = 60;

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json(await readBook());
}

export async function POST(req: Request) {
  const rl = limited(req, "zakat-review", 30, 60);
  if (rl) return rl;
  try {
    const b = await body(req, SCHEMAS.zakatReview);
    if (b instanceof Response) return b;
    const deny = await requireRole(req, { kind: "charity", campaign: b.campaign });
    if (deny) return deny;
    const me = sessionAddress(req)!;
    const state = await getState(0);
    const c = state.campaigns.find((x) => x.id === b.campaign);
    if (!c || !zakatEligible(c.category)) return Response.json({ error: "This campaign does not take zakat." }, { status: 400 });
    if (b.kind === "review") {
      if (!b.asnaf?.length || !b.method || !b.policy?.trim() || !b.reviewer?.trim()) return Response.json({ error: "Name the asnaf served, the method, your policy and the reviewing organization." }, { status: 400 });
      const expert = b.expertName?.trim() ? { name: b.expertName.trim(), role: (b.expertRole ?? "").trim(), at: b.expertAt ?? Math.floor(Date.now() / 1000) } : null;
      return Response.json(await addReview(me, { campaign: b.campaign, asnaf: [...new Set(b.asnaf as number[])].sort((x, y) => x - y), method: b.method, policy: b.policy.trim(), reviewer: b.reviewer.trim(), expert, note: b.note?.trim() }));
    }
    if (b.kind === "dispute") {
      if (!b.invoice || !state.invoices.some((i) => i.pda === b.invoice && i.campaign === b.campaign)) return Response.json({ error: "Choose an invoice of this campaign." }, { status: 400 });
      if (!b.reason?.trim() || !b.raisedBy) return Response.json({ error: "Say who raised it and why." }, { status: 400 });
      return Response.json(await addDispute(me, { campaign: b.campaign, invoice: b.invoice, raisedBy: b.raisedBy, reason: b.reason.trim() }));
    }
    if (!b.id || !b.note?.trim()) return Response.json({ error: "Say how the dispute was resolved." }, { status: 400 });
    await resolveDispute(b.campaign, b.id, b.note.trim());
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ error: programError(e) }, { status: 400 });
  }
}
