// Public check: is a file (given by its SHA-256, computed in the visitor's browser) on record,
// and does Solana carry that same hash (invoice account hash or memo of the anchor transaction)?
import { verifyHash } from "@/lib/evidence";
import { getState } from "@/lib/server";
import { metaById } from "@/lib/catalog";
import { limited } from "@/lib/ratelimit";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const rl = limited(req, "verify", 30, 60);
  if (rl) return rl;
  const sha256 = (new URL(req.url).searchParams.get("sha256") ?? "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(sha256)) return Response.json({ error: "Not a SHA-256 hash" }, { status: 400 });
  const state = await getState();
  const byHash = new Map(state.invoices.map((i) => [i.hash, { pda: i.pda, campaign: i.campaign, description: i.description }]));
  const r = await verifyHash(sha256, byHash);
  const campaign = r.evidence?.campaign ?? r.invoice?.campaign;
  return Response.json({ ...r, campaignTitle: campaign ? metaById(campaign)?.title ?? `Campaign #${campaign}` : null });
}
