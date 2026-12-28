// Campaign organiser submits a supplier invoice; the AI Auditor reviews it right away.
// With a file attached (multipart), the invoice account's hash IS the file's SHA-256: the browser
// computes it, the server recomputes it, and submit_invoice puts it on chain. The same file can
// never be submitted twice to a campaign (its account address is derived from that hash).
import { createHash } from "node:crypto";
import { PublicKey, Transaction } from "@solana/web3.js";
import { CHAIN, ruleAccounts, campaignPda, invoicePda, toUnits } from "@/lib/chain";
import { getState, keys, programAs, sendTx } from "@/lib/server";
import { auditInvoice } from "@/lib/auditor";
import { programError } from "@/lib/errors";
import { findByHash, recordInvoiceFile } from "@/lib/evidence";
import { limited } from "@/lib/ratelimit";
import { requireRole } from "@/lib/auth";
import { saveMeta } from "@/lib/invoiceMeta";
import { linkInvoice, orderForInvoice } from "@/lib/orders";

// a cold read from the public fallback RPC takes about 35 s (lib/rpcFailover.ts)
export const maxDuration = 60;

const MAX = 8 * 1024 * 1024;
const OK_MIME = /^(application\/pdf|image\/(jpeg|png|webp|heic))$/;

type Body = { campaign: number; qty: number; item: string; unit: number; supplier?: number; invoiceNo?: string; vkn?: string; date?: string; ettn?: string; order?: string };

export async function POST(req: Request) {
  const rl = limited(req, "invoice", 20, 60);
  if (rl) return rl;
  let b: Body;
  let file: File | null = null;
  if ((req.headers.get("content-type") ?? "").startsWith("multipart/form-data")) {
    const fd = await req.formData();
    const s = (k: string) => String(fd.get(k) ?? "");
    b = { campaign: Number(fd.get("campaign")), qty: Number(fd.get("qty")), item: s("item"), unit: Number(fd.get("unit")), supplier: Number(fd.get("supplier") ?? 0), invoiceNo: s("invoiceNo"), vkn: s("vkn"), date: s("date"), ettn: s("ettn"), order: s("order") };
    const f = fd.get("file");
    if (f instanceof File && f.size > 0) file = f;
  } else b = (await req.json()) as Body;

  // Only the charity that runs the campaign posts its invoices.
  const deny = await requireRole(req, { kind: "charity", campaign: Number(b.campaign) });
  if (deny) return deny;

  // This route signs with the samples' test charity key. A campaign run from another wallet needs that wallet's own signature.
  if ((await getState()).campaigns.find((c) => c.id === Number(b.campaign))?.authority !== keys.org.publicKey.toBase58())
    return Response.json({ error: "This campaign is run from its own wallet, so only that wallet can sign its invoices. Post it from Invoice review with that wallet." }, { status: 400 });

  const qty = Math.round(Number(b.qty));
  const unit = Number(b.unit);
  const item = String(b.item || "").trim().slice(0, 60);
  if (!(qty > 0) || !(unit > 0) || !item) return Response.json({ error: "Quantity, item and unit price are required" }, { status: 400 });

  const description = `${qty} × ${item} @ $${unit}`;
  const camp = campaignPda(Number(b.campaign));
  let hash: Buffer;
  let bytes: Buffer | null = null;
  const meta = {
    invoiceNo: String(b.invoiceNo ?? "").trim().slice(0, 30),
    vkn: String(b.vkn ?? "").replace(/\D/g, "").slice(0, 11),
    date: /^\d{4}-\d{2}-\d{2}$/.test(String(b.date ?? "")) ? String(b.date) : "",
    ettn: String(b.ettn ?? "").trim().slice(0, 36) || undefined,
    order: String(b.order ?? "").trim().toUpperCase().slice(0, 12) || undefined,
  };
  // Bought against a purchase order: it must exist, be for this campaign and not be invoiced yet.
  // The supplier on the order is paid, whatever the form says.
  let orderPayee: string | null = null;
  if (meta.order) {
    try {
      orderPayee = (await orderForInvoice(meta.order, Number(b.campaign))).supplierKey;
    } catch (e) {
      return Response.json({ error: (e as Error).message }, { status: 400 });
    }
  }
  if (file) {
    if (file.size > MAX) return Response.json({ error: "The file is larger than 8 MB" }, { status: 400 });
    if (!OK_MIME.test(file.type)) return Response.json({ error: "Invoice must be a PDF or a photo" }, { status: 400 });
    bytes = Buffer.from(await file.arrayBuffer());
    hash = createHash("sha256").update(bytes).digest();
    if (await findByHash(hash.toString("hex"))) return Response.json({ error: "This exact file was already submitted. An invoice can only be paid once." }, { status: 400 });
  } else {
    hash = createHash("sha256").update(`${camp.toBase58()}:${description}:${Date.now()}`).digest();
  }
  const pda = invoicePda(camp, hash);
  const payee = new PublicKey(orderPayee ?? CHAIN.suppliers[Math.max(0, b.supplier ?? 0) % CHAIN.suppliers.length]);
  const org = keys.org;
  const uri = file ? `sha256:${hash.toString("hex")}` : `ipfs://whitedon-demo/${hash.toString("hex").slice(0, 16)}`;
  try {
    const ix = await programAs(org)
      .methods.submitInvoice([...hash], toUnits(qty * unit), payee, description, uri)
      .accounts({ authority: org.publicKey, campaign: camp, invoice: pda })
      .remainingAccounts(ruleAccounts(camp, payee, (await getState()).campaigns.find((c) => c.id === Number(b.campaign))?.rules?.independent))
      .instruction();
    const sig = await sendTx(new Transaction().add(ix), [org]);
    if (meta.invoiceNo || meta.vkn || meta.date || meta.ettn || meta.order) await saveMeta(pda.toBase58(), meta);
    if (meta.order) await linkInvoice(meta.order, pda.toBase58());
    if (file) await recordInvoiceFile({ campaign: Number(b.campaign), invoice: pda.toBase58(), name: file.name, mime: file.type, size: file.size, sha256: hash.toString("hex"), tx: sig });
    const state = await getState(0);
    const inv = state.invoices.find((i) => i.pda === pda.toBase58());
    const note = inv ? await auditInvoice(inv, state, file && bytes ? { mime: file.type, bytes } : undefined) : null;
    return Response.json({ sig, invoice: pda.toBase58(), sha256: hash.toString("hex"), note });
  } catch (e) {
    return Response.json({ error: programError(e) }, { status: 400 });
  }
}
