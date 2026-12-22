// Live disaster feed (USGS + GDACS), matched to campaign regions. GET ?refresh=1 skips the cache.
import { disasterFeed } from "@/lib/disasters";
import { limited } from "@/lib/ratelimit";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const refresh = new URL(req.url).searchParams.get("refresh") === "1";
  if (refresh) {
    const rl = limited(req, "disasters", 3, 300);
    if (rl) return rl;
  }
  const f = await disasterFeed(refresh);
  return Response.json({ ...f, events: f.events.slice(0, 25) }, { headers: { "cache-control": "s-maxage=300, stale-while-revalidate=1800" } });
}
