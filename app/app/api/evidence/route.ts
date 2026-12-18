// Evidence records (hashes only) and delivery photos. A photo is hashed here, then the charity's
// key signs a memo carrying the hash on Solana. The photo itself is not stored.
import { createHash } from "node:crypto";
import { addDeliveryPhoto, listEvidence } from "@/lib/evidence";
import { getState } from "@/lib/server";
import { limited } from "@/lib/ratelimit";

export const dynamic = "force-dynamic";
const MAX = 8 * 1024 * 1024;

export async function GET() {
  return Response.json({ evidence: await listEvidence() });
}

export async function POST(req: Request) {
  const rl = limited(req, "evidence", 20, 60);
  if (rl) return rl;
  try {
    const fd = await req.formData();
    const file = fd.get("file");
    const invoice = String(fd.get("invoice") ?? "");
    if (!(file instanceof File) || !file.size) return Response.json({ error: "No photo" }, { status: 400 });
    if (file.size > MAX) return Response.json({ error: "The photo is larger than 8 MB" }, { status: 400 });
    if (!/^image\//.test(file.type)) return Response.json({ error: "A delivery photo must be an image" }, { status: 400 });
    const state = await getState(0);
    const inv = state.invoices.find((i) => i.pda === invoice);
    if (!inv) return Response.json({ error: "Invoice not found" }, { status: 404 });
    if (inv.status === "vetoed") return Response.json({ error: "This invoice was vetoed; nothing is delivered for it." }, { status: 400 });
    const bytes = Buffer.from(await file.arrayBuffer());
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const claimed = String(fd.get("sha256") ?? "");
    if (claimed && claimed !== sha256) return Response.json({ error: "The file changed on the way: the hash from your browser does not match. Nothing was recorded." }, { status: 400 });
    const ev = await addDeliveryPhoto({ campaign: inv.campaign, invoice, stage: inv.status === "paid" ? "after" : "before", name: file.name, mime: file.type, size: file.size, sha256 });
    return Response.json({ evidence: ev });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
