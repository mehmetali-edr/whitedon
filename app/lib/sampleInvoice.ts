// Builds a clearly labelled SAMPLE invoice as a real PDF file. Used by the showcase seed script
// (the PDFs under public/samples) and by the browser on /sandbox (one file per run). The SHA-256 of
// the exact bytes this returns is what goes on Solana as the invoice's fingerprint.
import { jsPDF } from "jspdf";

export type SampleInvoice = {
  no: string;
  /** YYYY-MM-DD */
  date: string;
  supplier: string;
  supplierWallet: string;
  buyer: string;
  campaign: string;
  line: { qty: number; item: string; unit: number };
  /** Extra line that makes the file unique, e.g. the sandbox run. */
  run?: string;
};

/** The built-in PDF fonts only cover Latin-1, so keep the text plain. */
const plain = (s: string) => s.replace(/…/g, "...").replace(/[^\x20-\x7e\xa0-\xff]/g, "");
const money = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function sampleInvoicePdf(v: SampleInvoice): Uint8Array<ArrayBuffer> {
  const d = new jsPDF({ unit: "mm", format: "a5" });
  const t = (s: string, x: number, y: number, right = false) => d.text(plain(s), x, y, right ? { align: "right" } : undefined);
  d.setFillColor(253, 240, 216).rect(0, 0, 148, 30, "F");
  d.setTextColor(120, 60, 20).setFont("helvetica", "bold").setFontSize(19);
  t("SAMPLE INVOICE", 12, 14);
  d.setFontSize(10.5);
  t("Test data, not a real purchase. Fictional supplier and buyer.", 12, 22);
  d.setTextColor(40, 30, 25).setFontSize(9.5);
  const row = (k: string, val: string, y: number) => {
    d.setFont("helvetica", "bold");
    t(k, 12, y);
    d.setFont("helvetica", "normal");
    t(val, 36, y);
  };
  row("Invoice no.", v.no, 41);
  row("Date", v.date, 48);
  row("Supplier", v.supplier, 55);
  row("Buyer", v.buyer, 62);
  row("Campaign", v.campaign, 69);
  if (v.run) row("Sandbox run", v.run, 76);

  d.setFillColor(245, 235, 222).rect(12, 86, 124, 8, "F");
  d.setFont("helvetica", "bold");
  t("Item", 15, 91.5);
  t("Qty", 88, 91.5, true);
  t("Unit price", 110, 91.5, true);
  t("Amount", 133, 91.5, true);
  d.setFont("helvetica", "normal");
  t(v.line.item, 15, 101);
  t(String(v.line.qty), 88, 101, true);
  t(money(v.line.unit), 110, 101, true);
  t(money(v.line.qty * v.line.unit), 133, 101, true);
  d.setDrawColor(200, 180, 160).line(12, 106, 136, 106);
  d.setFont("helvetica", "bold").setFontSize(11);
  t("Total", 76, 114, true);
  t(money(v.line.qty * v.line.unit) + " test dollars", 133, 114, true);

  d.setFont("helvetica", "normal").setFontSize(8).setTextColor(110, 90, 80);
  t("Paid, if approved, in tUSD (a Solana devnet test token with no value) to wallet", 12, 140);
  t(v.supplierWallet, 12, 145);
  t("The SHA-256 fingerprint of this exact file is written on Solana devnet as the invoice's hash.", 12, 153);
  t("Change one byte of the file and the fingerprint no longer matches.", 12, 158);
  // fixed metadata, so the same input always gives the same bytes
  d.setCreationDate(new Date(v.date + "T09:00:00Z"));
  d.setFileId("00000000000000000000000000000000");
  d.setProperties({ title: "SAMPLE INVOICE " + plain(v.no), subject: "Test data, not a real purchase", creator: "WhiteDon sample generator" });
  return new Uint8Array(d.output("arraybuffer"));
}
