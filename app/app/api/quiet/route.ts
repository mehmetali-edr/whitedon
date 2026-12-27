// "Give quietly": GET lists the donation accounts whose giver asked the site not to show them;
// POST marks the gifts of one transaction, signed by the giver's own wallet.
import { listQuiet, markQuiet } from "@/lib/quietServer";
import { limited } from "@/lib/ratelimit";

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json({ quiet: Object.keys(await listQuiet()) });
}

export async function POST(req: Request) {
  const rl = limited(req, "quiet", 10, 60);
  if (rl) return rl;
  let b: { sig?: unknown; address?: unknown; signature?: unknown };
  try { b = await req.json(); } catch { return Response.json({ error: "Bad request" }, { status: 400 }); }
  try {
    return Response.json({ ok: true, gifts: await markQuiet({ sig: b.sig, address: b.address, signature: b.signature }) });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
