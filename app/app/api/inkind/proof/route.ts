// Proofs on a goods parcel. The giver records the fingerprint of their own invoice or shipping receipt
// (signed in with the wallet that pledged; the file itself is not kept). The charity's depot adds a
// photo of the parcel as it arrived (signed in as the charity that runs the campaign). Each fingerprint
// is put on Solana. The depot photo is kept, downscaled, so the giver can see it.
import { createHash } from "node:crypto";
import { requireRole, sessionAddress } from "@/lib/auth";
import { addProof, readInkind } from "@/lib/inkind";
import { limited } from "@/lib/ratelimit";
import { store } from "@/lib/store";

export const dynamic = "force-dynamic";
const photoKey = (code: string) => `inkind-photo:${code}`;

export async function GET(req: Request) {
  const code = String(new URL(req.url).searchParams.get("code") ?? "").toUpperCase();
  if (!/^WD-[A-Z0-9]{3,12}$/.test(code)) return new Response("Not found", { status: 404 });
  const p = await store.get<{ mime: string; b64: string }>(photoKey(code));
  if (!p) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(p.b64, "base64"), { headers: { "content-type": p.mime, "cache-control": "public, max-age=3600" } });
}

export async function POST(req: Request) {
  const rl = limited(req, "inkind-proof", 10, 60);
  if (rl) return rl;
  let f: FormData;
  try { f = await req.formData(); } catch { return Response.json({ error: "Send the file as a form." }, { status: 400 }); }
  const code = String(f.get("code") ?? "").toUpperCase().trim();
  const which = f.get("which") === "depot" ? "depot" : "giver";
  const kind = f.get("kind") === "invoice" ? "invoice" : "shipping";
  const file = f.get("file");
  if (!(file instanceof File) || !file.size) return Response.json({ error: "Choose a file." }, { status: 400 });
  const sh = (await readInkind()).shipments.find((x) => x.code === code);
  if (!sh) return Response.json({ error: "No parcel with this shipping code." }, { status: 404 });
  if (which === "giver") {
    const me = sessionAddress(req);
    if (!me) return Response.json({ error: "Sign in with the wallet that pledged this parcel first.", auth: "signin" }, { status: 401 });
    if (me !== sh.donor) return Response.json({ error: "Only the wallet that pledged this parcel can add its receipt." }, { status: 403 });
    if (file.size > 10 * 1024 * 1024) return Response.json({ error: "The file is over 10 MB." }, { status: 400 });
  } else {
    const deny = await requireRole(req, { kind: "charity", campaign: sh.campaign });
    if (deny) return deny;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 600 * 1024) return Response.json({ error: "Send a JPEG, PNG or WebP photo under 600 KB." }, { status: 400 });
  }
  const bytes = Buffer.from(await file.arrayBuffer());
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  try {
    const x = await addProof(code, which, sha256, kind);
    if (which === "depot") await store.set(photoKey(code), { mime: file.type, b64: bytes.toString("base64") });
    return Response.json({ ok: true, sha256, proof: which === "giver" ? x.giverProof : x.depotPhoto });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
