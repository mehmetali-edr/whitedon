import { draftCampaign, openCampaign, type Draft } from "@/lib/campaignAgent";
import { programError } from "@/lib/errors";

export async function POST(req: Request) {
  const body = (await req.json()) as { action: "draft"; text: string; lang?: string } | { action: "open"; draft: Draft };
  try {
    if (body.action === "draft") {
      if (!body.text?.trim()) return Response.json({ error: "Describe the campaign in one sentence." }, { status: 400 });
      return Response.json(await draftCampaign(body.text, body.lang === "tr" ? "tr" : "en"));
    }
    const d = body.draft;
    if (!d?.title || !(d.category >= 0 && d.category <= 5) || !(d.goalUsd > 0))
      return Response.json({ error: "Draft is incomplete" }, { status: 400 });
    return Response.json(await openCampaign(d));
  } catch (e) {
    return Response.json({ error: programError(e) }, { status: 400 });
  }
}
