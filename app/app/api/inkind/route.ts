// In-kind giving API: need lists, pledges (by the donor's wallet address), shipping, and the
// depot's receipt / surplus redirect, which the charity key signs as a Solana memo.
import { requireRole } from "@/lib/auth";
import { PublicKey } from "@solana/web3.js";
import { limited } from "@/lib/ratelimit";
import { alternatives, checkPledge, markShipped, pledge, readInkind, receive, redirectSurplus } from "@/lib/inkind";
import { SCHEMAS, body } from "@/lib/validate";

export const dynamic = "force-dynamic";
const validAddr = (a: unknown): a is string => {
  if (typeof a !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a)) return false;
  try { return PublicKey.isOnCurve(new PublicKey(a).toBytes()); } catch { return false; }
};
const tag = (donor: string) => "Donor #" + donor.slice(0, 4);

export async function GET(req: Request) {
  const me = new URL(req.url).searchParams.get("address");
  const s = await readInkind();
  const shipments = s.shipments
    .map(({ donor, ...rest }) => ({ ...rest, donorTag: tag(donor), mine: !!me && donor === me }))
    .sort((a, b) => b.createdAt - a.createdAt);
  return Response.json({ needs: s.needs, shipments });
}

const strip = <T extends { donor: string }>({ donor, ...rest }: T) => ({ ...rest, donorTag: tag(donor), mine: true });

export async function POST(req: Request) {
  const b = await body(req, SCHEMAS.inkind);
  if (b instanceof Response) return b;
  if (b.action !== "check") {
    const rl = limited(req, "inkind", 30, 60);
    if (rl) return rl;
  }
  try {
    const cond = b.condition === "damaged" ? "damaged" : "ok";
    switch (b.action) {
      case "check":
        return Response.json(await checkPledge(Number(b.campaign), String(b.item), Number(b.qty)));
      case "alternatives":
        return Response.json({ alts: alternatives(await readInkind(), String(b.item), Number(b.campaign)) });
      case "pledge":
        if (!validAddr(b.address)) return Response.json({ error: "Connect your wallet first." }, { status: 400 });
        return Response.json({ shipment: strip(await pledge(b.address, Number(b.campaign), String(b.item), Number(b.qty))) });
      case "ship":
        if (!validAddr(b.address)) return Response.json({ error: "Connect your wallet first." }, { status: 400 });
        return Response.json({ shipment: strip(await markShipped(b.address, String(b.code), String(b.tracking ?? ""))) });
      case "receive":
      case "redirect": {
        // Only the charity whose depot holds the parcel signs its receipt or moves its surplus.
        const sh = (await readInkind()).shipments.find((x) => x.code === String(b.code ?? "").toUpperCase().trim());
        if (!sh) return Response.json({ error: "No parcel with this shipping code." }, { status: 404 });
        const deny = await requireRole(req, { kind: "charity", campaign: sh.campaign });
        if (deny) return deny;
        if (b.action === "redirect") return Response.json({ shipment: strip(await redirectSurplus(String(b.code), Number(b.to))) });
        const r = await receive({ code: String(b.code ?? ""), qty: Number(b.qty), condition: cond });
        return Response.json({ ...r, shipment: strip(r.shipment) });
      }
      default:
        return Response.json({ error: "Unknown action" }, { status: 400 });
    }
  } catch (e) {
    const err = e as Error & { alts?: unknown; left?: number };
    return Response.json({ error: err.message, alts: err.alts, left: err.left }, { status: 400 });
  }
}
