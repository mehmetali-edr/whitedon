// Provider webhooks. The body is never trusted (N-Genius does not sign it by default and does not resend
// failed calls): it only names an order, which is then read from the provider and verified.
import { limited } from "@/lib/ratelimit";
import { paymentByOrder, paymentsEnabled, verify } from "@/lib/payments/server";
import { tapConfig } from "@/lib/payments/tap";
import { tapHashOk, type TapCharge } from "@/lib/payments/tapModel";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!paymentsEnabled()) return Response.json({ error: "Card payments are not open here." }, { status: 404 });
  const rl = limited(req, "pay-hook", 120, 60);
  if (rl) return rl;
  if (new URL(req.url).searchParams.get("provider") === "tap") return tapHook(req);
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

/**
 * Tap posts the charge. Its hashstring is checked with the secret key, and even then the body only
 * names the charge: the charge is read again from Tap and verified like a return or a poll.
 */
async function tapHook(req: Request) {
  const tap = tapConfig();
  if (!tap.key) return Response.json({ error: "Not configured" }, { status: 404 });
  let c: TapCharge;
  try { c = (await req.json()) as TapCharge; } catch { return Response.json({ error: "Bad request" }, { status: 400 }); }
  if (!tapHashOk(c, req.headers.get("hashstring"), tap.key)) return Response.json({ error: "Forbidden" }, { status: 403 });
  const pid = typeof c.id === "string" ? await paymentByOrder(c.id) : null;
  if (pid) await verify(pid, "webhook");
  return Response.json({ ok: true });
}
