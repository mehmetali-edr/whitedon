// Purchase orders API. GET: all orders (or ?id=) with their live status (delivery photo and the
// invoice's state on chain). POST: create (charity), confirm-wallet / confirm-code / confirm-demo
// (supplier), cancel (charity, with a reason).
import { cancelOrder, confirmByCode, confirmByWallet, confirmDemo, confirmText, createOrder, getOrder, listOrders } from "@/lib/orders";
import { requireRole } from "@/lib/auth";
import { publicOrder, type Order } from "@/lib/orderTypes";
import { listEvidence } from "@/lib/evidence";
import { getState } from "@/lib/server";
import { limited } from "@/lib/ratelimit";
import { SCHEMAS, body } from "@/lib/validate";
import { NOT_WIRED, ownRun } from "@/lib/ownCampaign";

// a cold read from the public fallback RPC takes about 35 s (lib/rpcFailover.ts)
export const maxDuration = 60;

export const dynamic = "force-dynamic";

async function withStatus(orders: Order[]) {
  const [state, ev] = await Promise.all([getState().catch(() => null), listEvidence().catch(() => [])]);
  return orders.map((o) => {
    const p = publicOrder(o);
    if (!o.invoice || o.status === "cancelled") return { ...p, confirmText: confirmText(o) };
    const inv = state?.invoices.find((i) => i.pda === o.invoice);
    const photos = ev.filter((e) => e.invoice === o.invoice && e.kind === "delivery" && !e.withdrawn);
    const status = inv?.status === "paid" ? "paid" : inv?.status === "vetoed" ? "vetoed" : photos.length ? "delivered" : "invoiced";
    return {
      ...p,
      status,
      confirmText: confirmText(o),
      delivery: photos.map((x) => ({ at: x.at, tx: x.anchorTx, sha256: x.sha256, takenAt: (x as { takenAt?: number }).takenAt })),
      invoiceView: inv ? { status: inv.status, amount: inv.amount, aiScore: inv.aiScore, aiHeld: inv.aiHeld, approvals: inv.approvals.length } : undefined,
    };
  });
}

export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  const all = Object.values(await listOrders()).sort((a, b) => b.createdAt - a.createdAt);
  const list = id ? all.filter((o) => o.id === id.toUpperCase()) : all;
  return Response.json({ orders: await withStatus(list) });
}

export async function POST(req: Request) {
  const rl = limited(req, "orders", 30, 60);
  if (rl) return rl;
  const b = await body(req, SCHEMAS.orders);
  if (b instanceof Response) return b;
  try {
    // Placing, cancelling or demo-confirming an order is the charity's job: the signed-in wallet must run that campaign.
    if (["create", "cancel", "confirm-demo"].includes(b.action)) {
      const campaign = b.action === "create" ? Number(b.campaign) : (await getOrder(String(b.id)))?.campaign;
      if (campaign === undefined) return Response.json({ error: "Order not found" }, { status: 404 });
      const deny = await requireRole(req, { kind: "charity", campaign });
      if (deny) return deny;
      const c = (await getState()).campaigns.find((x) => x.id === campaign);
      if (c && ownRun(c)) return Response.json({ error: NOT_WIRED }, { status: 400 });
    }
    switch (b.action) {
      case "create": {
        const { order, code } = await createOrder({ campaign: Number(b.campaign), supplier: Number(b.supplier), line: b.line ?? {}, quotes: b.quotes, quoteReason: b.quoteReason });
        return Response.json({ order: publicOrder(order), code });
      }
      case "confirm-wallet":
        return Response.json({ order: publicOrder(await confirmByWallet(String(b.id), b.sig)) });
      case "confirm-code":
        return Response.json({ order: publicOrder(await confirmByCode(String(b.id), String(b.code ?? ""))) });
      case "confirm-demo":
        return Response.json({ order: publicOrder(await confirmDemo(String(b.id))) });
      case "cancel":
        return Response.json({ order: publicOrder(await cancelOrder(String(b.id), String(b.reason ?? ""))) });
      default:
        return Response.json({ error: "Unknown action" }, { status: 400 });
    }
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
