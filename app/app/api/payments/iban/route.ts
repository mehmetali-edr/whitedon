// B4: the bank transfer test. AED only; no bank is connected and nothing on Solana changes.
import { paymentsEnabled } from "@/lib/payments/server";
import { expectTransfer, simulateStatement } from "@/lib/payments/ibanServer";
import { newOwnerToken, ownerCookie, ownerHashOf, ownerToken } from "@/lib/payments/owner";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!paymentsEnabled()) return Response.json({ error: "Test payments are not open here." }, { status: 404 });
  const url = new URL(req.url);
  const b = (await req.json().catch(() => ({}))) as { action?: unknown; slug?: unknown; purpose?: unknown; amount?: unknown; ref?: unknown };
  const token = ownerToken(req.headers.get("cookie")) ?? newOwnerToken();
  try {
    const body = b.action === "expect" ? { transfer: await expectTransfer(b.slug, b.purpose, b.amount, ownerHashOf(token)) }
      : b.action === "simulate" && typeof b.ref === "string" ? await simulateStatement(b.ref, ownerHashOf(token))
      : null;
    if (!body) return Response.json({ error: "Unknown action." }, { status: 400 });
    const res = Response.json(body);
    res.headers.append("Set-Cookie", ownerCookie(token, url.protocol === "https:"));
    return res;
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
