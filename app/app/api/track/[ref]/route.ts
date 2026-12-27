// Timeline for one donation (tx signature or donation receipt account). See lib/track.ts.
import { isAddress, isSignature, track } from "@/lib/track";
import { limited } from "@/lib/ratelimit";
import { sessionAddress } from "@/lib/auth";
import { listQuiet } from "@/lib/quietServer";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ ref: string }> }) {
  const rl = limited(req, "track", 60, 60);
  if (rl) return rl;
  const { ref } = await ctx.params;
  if (!isSignature(ref) && !isAddress(ref)) return Response.json({ error: "Paste a Solana transaction signature or a donation receipt address." }, { status: 400 });
  try {
    const t = await track(ref);
    if (!t) return Response.json({ error: "This is not a WhiteDon donation we know of. If you just donated, wait a few seconds." }, { status: 404 });
    // a quiet gift: only its own giver (signed in) sees the wallet and the amount
    const quiet = await listQuiet();
    if (t.parts.some((p) => quiet[p.receipt]) && sessionAddress(req) !== t.donor) {
      t.donor = "";
      for (const p of t.parts) if (quiet[p.receipt]) {
        Object.assign(p, { amount: 0, used: null, left: null, quiet: true });
        p.steps = p.steps.map((s) => (s.kind === "donation" ? { ...s, title: "A gift, given quietly", detail: "The giver asked WhiteDon not to show their wallet or the amount. The Solana record stays public.", who: undefined } : s));
      }
    }
    return Response.json(t);
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 503 });
  }
}
