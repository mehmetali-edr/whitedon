// Back from a provider page that names only its own charge (Tap adds tap_id): which payment is it?
// Only the browser that started the payment gets the answer, so a charge id seen elsewhere (Tap's
// shared test dashboard) leads nowhere.
import { limited } from "@/lib/ratelimit";
import { paymentByOrder, paymentsEnabled, readPayment } from "@/lib/payments/server";
import { isOwner, ownerToken } from "@/lib/payments/owner";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!paymentsEnabled()) return Response.json({ error: "Card payments are not open here." }, { status: 404 });
  const rl = limited(req, "pay-by-order", 30, 60);
  if (rl) return rl;
  const ref = new URL(req.url).searchParams.get("tap_id") ?? "";
  if (!/^chg_[A-Za-z0-9]{8,64}$/.test(ref)) return Response.json({ error: "No payment reference in this address." }, { status: 400 });
  const pid = await paymentByOrder(ref);
  const r = pid ? await readPayment(pid) : null;
  if (!r || !isOwner(r, ownerToken(req.headers.get("cookie")))) return Response.json({ error: "This payment can be opened only from the browser that started it. Open it there, or start a new test payment." }, { status: 404 });
  return Response.json({ id: r.id });
}
