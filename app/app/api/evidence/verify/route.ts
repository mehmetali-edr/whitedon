// Public check: is a file (given by its SHA-256, computed in the visitor's browser) on record,
// and does Solana carry that same hash (invoice account hash or memo of the anchor transaction)?
import { verifyHash } from "@/lib/evidence";
import { getState } from "@/lib/server";
import { campaignName } from "@/lib/catalog";
import { limited } from "@/lib/ratelimit";

// a cold read from the public fallback RPC takes about 35 s (lib/rpcFailover.ts)
export const maxDuration = 60;

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const rl = limited(req, "verify", 30, 60);
  if (rl) return rl;
  const sha256 = (new URL(req.url).searchParams.get("sha256") ?? "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(sha256)) return Response.json({ error: "Not a SHA-256 hash" }, { status: 400 });
  const state = await getState();
  const byHash = new Map(state.invoices.map((i) => [i.hash, { pda: i.pda, campaign: i.campaign, description: i.description }]));
  const r = await verifyHash(sha256, byHash);
  // Delivery photos a witness confirmed: the hash is in the delivery account itself.
  const inv = state.invoices.find((i) => i.deliveries?.some((d) => d.photo === sha256));
  const delivery = inv ? { pda: inv.deliveries!.find((d) => d.photo === sha256)!.pda, description: inv.description } : null;
  const campaign = r.evidence?.campaign ?? r.invoice?.campaign ?? inv?.campaign;
  return Response.json({ ...r, found: r.found || !!delivery, delivery, campaignTitle: campaign ? campaignName(campaign) : null });
}
