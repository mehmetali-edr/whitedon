// Solana Pay transaction request behind the campaign QR (solana:https://…/api/pay/<slug>?amount=&reference=).
// GET: the label and icon the wallet shows. POST {account}: the unsigned donate transaction.
import { findCampaign, parseAmount, parseKey, phoneTx } from "@/lib/phonePay";
import { limited } from "@/lib/ratelimit";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ slug: string }> };
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET,POST,OPTIONS", "Access-Control-Allow-Headers": "Content-Type" };

export async function GET(req: Request, { params }: Ctx) {
  const { slug } = await params;
  const meta = await findCampaign(slug);
  return Response.json({ label: meta ? `WhiteDon · ${meta.title}` : "WhiteDon", icon: new URL(req.url).origin + "/icon.png" }, { headers: cors });
}

export const OPTIONS = () => new Response(null, { headers: cors });

export async function POST(req: Request, { params }: Ctx) {
  const rl = limited(req, "solpay", 20, 60);
  if (rl) return rl;
  const { slug } = await params;
  try {
    const q = new URL(req.url).searchParams;
    const amount = parseAmount(q.get("amount"));
    const reference = q.get("reference") ? parseKey(q.get("reference"), "reference") : undefined;
    const body = await req.json().catch(() => ({}));
    const r = await phoneTx(slug, parseKey(body.account), amount, reference);
    return Response.json({ transaction: r.transaction, message: r.message }, { headers: cors });
  } catch (e) {
    return Response.json({ error: (e as Error).message, message: (e as Error).message }, { status: 400, headers: cors });
  }
}
