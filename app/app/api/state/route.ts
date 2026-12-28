import { getState } from "@/lib/server";
import { invoicePrice, ruleAudit } from "@/lib/auditor";
import { listWithdrawn } from "@/lib/withdraw";
import { listMetas } from "@/lib/invoiceMeta";
import { listOrders } from "@/lib/orders";

// a cold read from the public fallback RPC takes about 35 s (lib/rpcFailover.ts)
export const maxDuration = 60;

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const state = await getState();
    const metas = await listMetas().catch(() => ({}));
    const orders = Object.values(await listOrders().catch(() => ({})));
    const withdrawn = await listWithdrawn().catch(() => ({} as Awaited<ReturnType<typeof listWithdrawn>>));
    // Serverless instances do not share /tmp, so an Auditor note can be
    // missing here. The score and hold are on chain; rebuild the explanation
    // from the deterministic rules so the reasons are always shown.
    const invoices = state.invoices.map((i) => (withdrawn[i.pda] ? { ...i, withdrawn: withdrawn[i.pda] } : i)).map((inv) => {
      if (inv.note || !inv.audited) return inv;
      const c = state.campaigns.find((x) => x.id === inv.campaign);
      if (!c) return inv;
      const r = ruleAudit(inv, c, state, metas, orders, invoicePrice(inv, state, orders));
      const over = r.ref && r.line && r.line.unit > r.ref.max ? Math.round((r.line.unit / r.ref.max - 1) * 100) : 0;
      return {
        ...inv,
        note: {
          score: inv.aiScore,
          hold: inv.aiHeld,
          verdict: inv.aiHeld
            ? over && r.ref ? `${r.ref.name} is priced ${over}% above market. Held until every signer approves.` : "This invoice needs a closer look. Held until every signer approves."
            : "Priced within the fair range. Normal signer threshold applies.",
          reasons: r.reasons,
          mode: "rules" as const,
          at: inv.time * 1000,
        },
      };
    });
    return Response.json({ ...state, invoices });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 503 });
  }
}
