// Invoices of campaigns run from the charity's own wallet.
// JSON { action: "build" }: checks the line, the payee and the file's fingerprint, returns an UNSIGNED transaction.
// multipart { invoice, file }: once it is on Solana, records the file's fingerprint and runs the AI Auditor.
import { buildInvoice, buildTag, recordInvoice } from "@/lib/charityInvoices";
import { requireRole, sessionAddress } from "@/lib/auth";
import { programError } from "@/lib/errors";
import { INVOICE_MIME, MAX_INVOICE_FILE } from "@/lib/ownCampaign";
import { limited } from "@/lib/ratelimit";
import { getState } from "@/lib/server";
import { SCHEMAS, body } from "@/lib/validate";

// a cold read from the public fallback RPC takes about 35 s (lib/rpcFailover.ts)
export const maxDuration = 60;

export async function POST(req: Request) {
  const upload = (req.headers.get("content-type") ?? "").startsWith("multipart/form-data");
  const rl = limited(req, upload ? "charity-invoice-file" : "charity-invoice", 20, 60);
  if (rl) return rl;
  try {
    if (!upload) {
      const raw = await req.json().catch(() => null);
      const h = new Headers(req.headers);
      h.delete("content-length");
      const again = new Request(req.url, { method: "POST", headers: h, body: JSON.stringify(raw) });
      if (raw?.action === "tag") {
        // tag an invoice that is already on Solana (a charity's own zakat campaign)
        const t = await body(again, SCHEMAS.charityTag);
        if (t instanceof Response) return t;
        const inv = (await getState(0)).invoices.find((i) => i.pda === t.invoice);
        if (!inv) return Response.json({ error: "Unknown invoice." }, { status: 404 });
        const deny = await requireRole(req, { kind: "charity", campaign: inv.campaign });
        if (deny) return deny;
        return Response.json(await buildTag(sessionAddress(req)!, t));
      }
      const b = await body(again, SCHEMAS.charityInvoice);
      if (b instanceof Response) return b;
      const deny = await requireRole(req, { kind: "charity", campaign: Number(b.campaign) });
      if (deny) return deny;
      return Response.json(await buildInvoice(sessionAddress(req)!, b));
    }
    if (!sessionAddress(req)) return Response.json({ error: "Sign in with the wallet that runs the campaign first.", auth: "signin" }, { status: 401 });
    if (Number(req.headers.get("content-length") ?? 0) > MAX_INVOICE_FILE + 20_000) return Response.json({ error: "The file is larger than 4 MB." }, { status: 400 });
    const fd = await req.formData();
    const file = fd.get("file"), pda = String(fd.get("invoice") ?? "");
    if (!(file instanceof File) || !file.size) return Response.json({ error: "Attach the invoice file." }, { status: 400 });
    if (file.size > MAX_INVOICE_FILE) return Response.json({ error: "The file is larger than 4 MB." }, { status: 400 });
    if (!INVOICE_MIME.test(file.type)) return Response.json({ error: "The invoice must be a PDF or a photo." }, { status: 400 });
    const inv = (await getState(0)).invoices.find((i) => i.pda === pda);
    if (!inv) return Response.json({ error: "The invoice is not on Solana yet. Wait a few seconds and try again." }, { status: 404 });
    const deny = await requireRole(req, { kind: "charity", campaign: inv.campaign });
    if (deny) return deny;
    const s = (k: string) => String(fd.get(k) ?? "");
    return Response.json(await recordInvoice(sessionAddress(req)!, pda, { name: file.name, mime: file.type, bytes: Buffer.from(await file.arrayBuffer()) }, { invoiceNo: s("invoiceNo"), date: s("date"), ettn: s("ettn") }));
  } catch (e) {
    return Response.json({ error: programError(e) }, { status: 400 });
  }
}
