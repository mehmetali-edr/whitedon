// Provider webhooks. The body is never trusted (N-Genius does not sign it by default and does not resend
// failed calls): it only names an order, which is then read from the provider and verified.
import { limited } from "@/lib/ratelimit";
import { paymentByOrder, paymentsEnabled, verify } from "@/lib/payments/server";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!paymentsEnabled()) return Response.json({ error: "Card payments are not open here." }, { status: 404 });
  const rl = limited(req, "pay-hook", 120, 60);
  if (rl) return rl;
  // optional shared secret in a custom header, when one is set in the provider's portal
  const secret = process.env.NGENIUS_WEBHOOK_SECRET, header = process.env.NGENIUS_WEBHOOK_HEADER || "x-whitedon-webhook";
  if (secret && req.headers.get(header) !== secret) return Response.json({ error: "Forbidden" }, { status: 403 });
  let b: { order?: { reference?: unknown }; orderReference?: unknown };
  try { b = await req.json(); } catch { return Response.json({ ok: true }); }
  const ref = typeof b.orderReference === "string" ? b.orderReference : typeof b.order?.reference === "string" ? b.order.reference : null;
  const pid = ref ? await paymentByOrder(ref) : null;
  if (pid) await verify(pid, "webhook");
  // the same answer whether or not the order is known: the caller learns nothing from it
  return Response.json({ ok: true });
}
