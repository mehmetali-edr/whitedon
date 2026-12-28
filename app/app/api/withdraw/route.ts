// The charity withdraws an invoice before any signer acted on it, with a signed reason.
import { withdrawInvoice } from "@/lib/withdraw";
import { limited } from "@/lib/ratelimit";
import { requireRole } from "@/lib/auth";
import { getState } from "@/lib/server";
import { SCHEMAS, body } from "@/lib/validate";

// a cold read from the public fallback RPC takes about 35 s (lib/rpcFailover.ts)
export const maxDuration = 60;

export async function POST(req: Request) {
  const rl = limited(req, "withdraw", 10, 60);
  if (rl) return rl;
  const b = await body(req, SCHEMAS.withdraw);
  if (b instanceof Response) return b;
  const inv = (await getState()).invoices.find((i) => i.pda === String(b.invoice ?? ""));
  if (!inv) return Response.json({ error: "Invoice not found" }, { status: 404 });
  const deny = await requireRole(req, { kind: "charity", campaign: inv.campaign });
  if (deny) return deny;
  try {
    const w = await withdrawInvoice(String(b.invoice ?? ""), String(b.reason ?? ""), b.sig);
    return Response.json("memo" in w ? w : { withdrawn: w });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
