// Display exchange rates (ECB reference rates); { rates: null } when unavailable.
import { fxRates } from "@/lib/fx";

export const dynamic = "force-dynamic";

export async function GET() {
  const t = await fxRates();
  return Response.json(t ?? { rates: null });
}
