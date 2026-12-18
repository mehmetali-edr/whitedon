// The charity withdraws an invoice before any signer acted on it, with a signed reason.
import { withdrawInvoice } from "@/lib/withdraw";
import { limited } from "@/lib/ratelimit";

export async function POST(req: Request) {
  const rl = limited(req, "withdraw", 10, 60);
  if (rl) return rl;
  const b = await req.json().catch(() => ({}));
  try {
    return Response.json({ withdrawn: await withdrawInvoice(String(b.invoice ?? ""), String(b.reason ?? "")) });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
