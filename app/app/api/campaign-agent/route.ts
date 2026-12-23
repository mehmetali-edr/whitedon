import { draftCampaign, openCampaign, type Draft } from "@/lib/campaignAgent";
import { programError } from "@/lib/errors";
import { requireRole } from "@/lib/auth";
import { limited } from "@/lib/ratelimit";
import { SCHEMAS, body as readBody } from "@/lib/validate";

export async function POST(req: Request) {
  const rl = limited(req, "campaign-agent", 10, 60);
  if (rl) return rl;
  const parsed = await readBody(req, SCHEMAS.campaignAgent);
  if (parsed instanceof Response) return parsed;
  const body = parsed as { action: "draft"; text: string; lang?: string } | { action: "open"; draft: Draft };
  try {
    if (body.action === "draft") {
      if (!body.text?.trim()) return Response.json({ error: "Describe the campaign in one sentence." }, { status: 400 });
      return Response.json(await draftCampaign(body.text, body.lang === "tr" ? "tr" : "en"));
    }
    // Opening a campaign on chain is for a verified charity.
    const deny = await requireRole(req, { kind: "any-charity" });
    if (deny) return deny;
    const d = body.draft;
    if (!d?.title || !(d.category >= 0 && d.category <= 5) || !(d.goalUsd > 0))
      return Response.json({ error: "Draft is incomplete" }, { status: 400 });
    return Response.json(await openCampaign(d));
  } catch (e) {
    return Response.json({ error: programError(e) }, { status: 400 });
  }
}
