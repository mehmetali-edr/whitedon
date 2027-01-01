// Whether card payments (test) are open on this deployment, and with which provider.
import { CARD_CAMPAIGNS, paymentsEnabled, simStatus } from "@/lib/payments/server";
import { cardProviderInfo } from "@/lib/payments/providers";

export const dynamic = "force-dynamic";

export async function GET() {
  const on = paymentsEnabled();
  // R03: whether the settlement simulation can be chosen here, and why not
  const sim = on ? await simStatus().catch(() => ({ available: false, reason: "The settlement simulation could not be checked.", partner: "" })) : null;
  return Response.json({ enabled: on, campaigns: on ? CARD_CAMPAIGNS : [], provider: on ? cardProviderInfo().name : null, providerNote: on ? cardProviderInfo().note : null, settlementSim: sim });
}
