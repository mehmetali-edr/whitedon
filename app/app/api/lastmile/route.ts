// Last-mile hand-offs. GET ?campaign= | ?ref= | ?id= (public). POST create (the charity that runs the
// campaign) or confirm (anyone with the code, or a wallet that signs the confirmation text).
import bs58 from "bs58";
import { ed25519Ok, requireRole, sessionAddress, validAddress } from "@/lib/auth";
import { confirmHandoff, confirmText, createHandoff, getHandoff, listHandoffs } from "@/lib/lastmile";
import { getState } from "@/lib/server";
import { readInkind } from "@/lib/inkind";
import { limited } from "@/lib/ratelimit";
import { SCHEMAS, body } from "@/lib/validate";
import { NOT_WIRED, ownRun } from "@/lib/ownCampaign";

// a cold read from the public fallback RPC takes about 35 s (lib/rpcFailover.ts)
export const maxDuration = 60;

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  if (q.get("id")) return Response.json({ handoff: await getHandoff(q.get("id")!) });
  const campaign = q.get("campaign");
  return Response.json({ handoffs: await listHandoffs({ campaign: campaign ? Number(campaign) : undefined, ref: q.get("ref") ?? undefined }) });
}

export async function POST(req: Request) {
  const rl = limited(req, "lastmile", 20, 60);
  if (rl) return rl;
  const b = await body(req, SCHEMAS.lastmile);
  if (b instanceof Response) return b;
  try {
    if (b.action === "create") {
      const refKind = b.refKind === "shipment" ? "shipment" : "invoice";
      let campaign: number, label: string;
      if (refKind === "invoice") {
        const inv = (await getState()).invoices.find((i) => i.pda === b.ref);
        if (!inv || inv.status !== "paid") throw new Error("Pick a paid invoice: goods reach the distribution point after the supplier is paid.");
        campaign = inv.campaign;
        label = inv.description;
      } else {
        const s = (await readInkind()).shipments.find((x) => x.code === b.ref);
        if (!s || s.status !== "received") throw new Error("Pick an in-kind shipment the depot has received.");
        campaign = s.campaign;
        label = `${s.item} (in-kind ${s.code})`;
      }
      const denied = await requireRole(req, { kind: "charity", campaign });
      if (denied) return denied;
      const c = (await getState()).campaigns.find((x) => x.id === campaign);
      if (c && ownRun(c)) throw new Error(NOT_WIRED);
      return Response.json(await createHandoff({ campaign, refKind, ref: String(b.ref), label: String(b.label || label), expected: Number(b.expected) || 1, createdBy: sessionAddress(req)! }));
    }
    if (b.action === "confirm") {
      const h = await getHandoff(String(b.id ?? ""));
      if (!h) throw new Error("Unknown hand-off code.");
      const count = Math.max(1, Math.round(Number(b.count) || 1));
      const condition = String(b.condition ?? "ok");
      if (b.wallet) {
        if (!validAddress(b.wallet)) throw new Error("Invalid wallet address.");
        const ok = ed25519Ok(b.wallet, confirmText(h, count, condition), bs58.decode(String(b.signature ?? "")));
        return Response.json(await confirmHandoff({ id: h.id, count, condition, wallet: b.wallet, walletOk: ok }));
      }
      return Response.json(await confirmHandoff({ id: h.id, count, condition, code: String(b.code ?? "") }));
    }
    return Response.json({ error: "Unknown action" }, { status: 400 });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
