// Campaign agent API.
// draft: one sentence becomes a draft (open to everyone; writes nothing).
// build: a verified organization's wallet gets an UNSIGNED transaction that opens the campaign on the new rules.
// record: once that wallet sent it, keep the story and place next to what is on Solana.
import { draftCampaign } from "@/lib/campaignAgent";
import { buildOpen, recordOpen } from "@/lib/charityCampaigns";
import type { OpenDraft } from "@/lib/openRules";
import { programError } from "@/lib/errors";
import { requireRole, sessionAddress } from "@/lib/auth";
import { limited } from "@/lib/ratelimit";
import { SCHEMAS, body as readBody } from "@/lib/validate";

type Body =
  | { action: "draft"; text?: string; lang?: string }
  | { action: "build"; draft?: OpenDraft; signers?: string[]; independent?: string }
  | { action: "record"; id?: number; words?: { location: string; blurb: string } };

export async function POST(req: Request) {
  const parsed = await readBody(req, SCHEMAS.campaignAgent);
  if (parsed instanceof Response) return parsed;
  const b = parsed as Body;
  // counted per action, so drafting a lot never blocks saving a campaign that is already on Solana
  const rl = limited(req, "campaign-agent-" + b.action, b.action === "draft" ? 10 : 20, 60);
  if (rl) return rl;
  try {
    if (b.action === "draft") {
      if (!b.text?.trim()) return Response.json({ error: "Describe the campaign in one sentence." }, { status: 400 });
      return Response.json(await draftCampaign(b.text, b.lang === "tr" ? "tr" : "en"));
    }
    // The wallet's role is read from the desk's approvals on every call, never from the request.
    const deny = await requireRole(req, { kind: "verified-org" });
    if (deny) return deny;
    const me = sessionAddress(req)!;
    if (b.action === "build") return Response.json(await buildOpen(me, b.draft!, b.signers ?? [], b.independent ?? ""));
    return Response.json({ meta: await recordOpen(me, Number(b.id), b.words ?? { location: "", blurb: "" }) });
  } catch (e) {
    return Response.json({ error: programError(e) }, { status: 400 });
  }
}
