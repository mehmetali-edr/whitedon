// Whether card payments (test) are open on this deployment, and with which provider.
import { CARD_CAMPAIGNS, paymentsEnabled } from "@/lib/payments/server";

export const dynamic = "force-dynamic";

export function GET() {
  const on = paymentsEnabled();
  return Response.json({ enabled: on, campaigns: on ? CARD_CAMPAIGNS : [], provider: on ? (process.env.NGENIUS_API_KEY && process.env.NGENIUS_OUTLET_REF ? "ngenius" : "simulated") : null });
}
