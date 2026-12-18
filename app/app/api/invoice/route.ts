// Campaign organiser submits a supplier invoice; the AI Auditor reviews it right away.
// With a file attached (multipart), the invoice account's hash IS the file's SHA-256: the browser
// computes it, the server recomputes it, and submit_invoice puts it on chain. The same file can
// never be submitted twice to a campaign (its account address is derived from that hash).
import { createHash } from "node:crypto";
import { PublicKey, Transaction } from "@solana/web3.js";
import { CHAIN, campaignPda, invoicePda, toUnits } from "@/lib/chain";
import { getState, keys, programAs, sendTx } from "@/lib/server";
import { auditInvoice } from "@/lib/auditor";
import { programError } from "@/lib/errors";
import { findByHash, recordInvoiceFile } from "@/lib/evidence";
import { limited } from "@/lib/ratelimit";

const MAX = 8 * 1024 * 1024;
const OK_MIME = /^(application\/pdf|image\/(jpeg|png|webp|heic))$/;

type Body = { campaign: number; qty: number; item: string; unit: number; supplier?: number };

export async function POST(req: Request) {
  const rl = limited(req, "invoice", 20, 60);
  if (rl) return rl;
  let b: Body;
  let file: File | null = null;
  if ((req.headers.get("content-type") ?? "").startsWith("multipart/form-data")) {
    const fd = await req.formData();
    b = { campaign: Number(fd.get("campaign")), qty: Number(fd.get("qty")), item: String(fd.get("item") ?? ""), unit: Number(fd.get("unit")), supplier: Number(fd.get("supplier") ?? 0) };
    const f = fd.get("file");
    if (f instanceof File && f.size > 0) file = f;
  } else b = (await req.json()) as Body;

  const qty = Math.round(Number(b.qty));
  const unit = Number(b.unit);
  const item = String(b.item || "").trim().slice(0, 60);
  if (!(qty > 0) || !(unit > 0) || !item) return Response.json({ error: "Quantity, item and unit price are required" }, { status: 400 });

  const description = `${qty} × ${item} @ $${unit}`;
  const camp = campaignPda(Number(b.campaign));
  let hash: Buffer;
  if (file) {
    if (file.size > MAX) return Response.json({ error: "The file is larger than 8 MB" }, { status: 400 });
    if (!OK_MIME.test(file.type)) return Response.json({ error: "Invoice must be a PDF or a photo" }, { status: 400 });
    hash = createHash("sha256").update(Buffer.from(await file.arrayBuffer())).digest();
    if (await findByHash(hash.toString("hex"))) return Response.json({ error: "This exact file was already submitted. An invoice can only be paid once." }, { status: 400 });
  } else {
    hash = createHash("sha256").update(`${camp.toBase58()}:${description}:${Date.now()}`).digest();
  }
  const pda = invoicePda(camp, hash);
  const payee = new PublicKey(CHAIN.suppliers[Math.max(0, b.supplier ?? 0) % CHAIN.suppliers.length]);
  const org = keys.org;
  const uri = file ? `sha256:${hash.toString("hex")}` : `ipfs://whitedon-demo/${hash.toString("hex").slice(0, 16)}`;
  try {
    const ix = await programAs(org)
      .methods.submitInvoice([...hash], toUnits(qty * unit), payee, description, uri)
      .accounts({ authority: org.publicKey, campaign: camp, invoice: pda })
      .instruction();
    const sig = await sendTx(new Transaction().add(ix), [org]);
    if (file) await recordInvoiceFile({ campaign: Number(b.campaign), invoice: pda.toBase58(), name: file.name, mime: file.type, size: file.size, sha256: hash.toString("hex"), tx: sig });
    const state = await getState(0);
    const inv = state.invoices.find((i) => i.pda === pda.toBase58());
    const note = inv ? await auditInvoice(inv, state) : null;
    return Response.json({ sig, invoice: pda.toBase58(), sha256: hash.toString("hex"), note });
  } catch (e) {
    return Response.json({ error: programError(e) }, { status: 400 });
  }
}
