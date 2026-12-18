// Timeline for one donation (tx signature or donation receipt account). See lib/track.ts.
import { isAddress, isSignature, track } from "@/lib/track";
import { limited } from "@/lib/ratelimit";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ ref: string }> }) {
  const rl = limited(req, "track", 60, 60);
  if (rl) return rl;
  const { ref } = await ctx.params;
  if (!isSignature(ref) && !isAddress(ref)) return Response.json({ error: "Paste a Solana transaction signature or a donation receipt address." }, { status: 400 });
  try {
    const t = await track(ref);
    if (!t) return Response.json({ error: "This is not a WhiteDon donation we know of. If you just donated, wait a few seconds." }, { status: 404 });
    return Response.json(t);
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 503 });
  }
}
