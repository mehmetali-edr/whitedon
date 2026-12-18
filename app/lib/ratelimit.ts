// Best-effort per-IP rate limit (in memory, per server instance). Enough to stop a script from
// draining the testnet faucet or flooding the store in a demo; not a security boundary.
import "server-only";

const hits = new Map<string, number[]>();

export function limited(req: Request, bucket: string, max: number, perSeconds: number) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || req.headers.get("x-real-ip") || "local";
  const key = bucket + "|" + ip;
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < perSeconds * 1000);
  if (recent.length >= max) {
    hits.set(key, recent);
    return Response.json({ error: "Too many requests; wait a minute and try again." }, { status: 429 });
  }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5000) hits.clear();
  return null;
}
