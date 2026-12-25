// Writes the sample invoice PDFs of the showcase campaigns to public/samples. A file that already
// exists is never rewritten: its SHA-256 is on Solana. Run from app/: npx tsx scripts/make-samples.mts
import { createHash } from "node:crypto";
import fs from "node:fs";
import { SHOWCASE_IDS, metaById } from "../lib/catalog";
import { sampleInvoicePdf } from "../lib/sampleInvoice";
import { invoicesOf, supplierOf } from "./showcase-data.mts";

for (const id of SHOWCASE_IDS)
  for (const i of invoicesOf(id)) {
    const path = `public/samples/${i.file}.pdf`;
    const meta = metaById(id)!;
    if (!fs.existsSync(path))
      fs.writeFileSync(path, sampleInvoicePdf({
        no: i.no, date: i.date, supplier: supplierOf(i).name, supplierWallet: supplierOf(i).key,
        buyer: `${meta.org} (sample organization)`, campaign: meta.title, line: { qty: i.qty, item: i.item, unit: i.unit },
      }));
    console.log(createHash("sha256").update(fs.readFileSync(path)).digest("hex").slice(0, 16), path);
  }
