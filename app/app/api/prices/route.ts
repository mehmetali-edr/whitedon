// Price reference API. No params: the public index table. With item, unit, price (and campaign):
// the comparison the signers see (index or pre-disaster baseline, plus the market estimate if on).
import { buildPoints, checkPrice, indexTable, marketEstimate } from "@/lib/priceIndex";
import { listOrders } from "@/lib/orders";
import { getState } from "@/lib/server";
import { disasterFeed } from "@/lib/disasters";
import { DISASTERS, FLAG_OVER, HOLD_OVER, QUOTE_THRESHOLD, MIN_QUOTES } from "@/lib/priceRules";

// a cold read from the public fallback RPC takes about 35 s (lib/rpcFailover.ts)
export const maxDuration = 60;

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  // The live feed registers a pre-disaster baseline for every region a current disaster reaches.
  const [state, orders] = await Promise.all([getState().catch(() => null), listOrders().catch(() => ({})), disasterFeed().catch(() => null)]);
  const points = buildPoints(state, Object.values(orders));
  const item = q.get("item");
  if (!item) {
    return Response.json({
      rows: indexTable(points),
      disasters: DISASTERS,
      rules: { flagOver: FLAG_OVER, holdOver: HOLD_OVER, quoteThreshold: QUOTE_THRESHOLD, minQuotes: MIN_QUOTES },
      counts: { seed: points.filter((p) => p.source === "seed").length, demo: points.filter((p) => p.source === "demo").length, invoices: points.filter((p) => p.source === "invoice").length, total: points.length, lastDate: points.map((p) => p.date).sort().at(-1) ?? null },
    });
  }
  const unit = q.get("unit") ?? "piece";
  const price = Number(q.get("price"));
  if (!(price > 0)) return Response.json({ error: "price is required" }, { status: 400 });
  const campaign = q.get("campaign") ? Number(q.get("campaign")) : undefined;
  const check = checkPrice(points, item, unit, price, campaign);
  const estimate = q.get("estimate") === "0" ? null : await marketEstimate(item, unit);
  return Response.json({ check, estimate });
}
