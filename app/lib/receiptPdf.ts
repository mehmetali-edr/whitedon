// Donation / zakat receipt as a PDF, made in the browser (nothing is sent anywhere).
// It carries the Solana receipt account and transaction, and a QR code to the tracking page.
import { jsPDF } from "jspdf";
import QRCode from "qrcode";
import { explorer } from "./chain";

export type ReceiptInput = {
  kind: "zakat" | "sadaqah" | "donation" | "faith";
  label?: string;
  amount: number;
  donor: string;
  campaign?: string;
  /** Donation receipt account (PDA) on Solana. */
  receipt?: string;
  tx?: string;
  /** For a zakat-year receipt. */
  year?: { label: string; zakat: number; sadaqah: number; splits: number };
  madhhab?: string;
  at: number;
};

const money = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " tUSD (devnet test dollars)";

export async function downloadReceipt(r: ReceiptInput) {
  const doc = await buildReceipt(r, location.origin);
  doc.save(`whitedon-${r.kind}-receipt-${(r.tx ?? r.receipt ?? String(r.at)).slice(0, 10)}.pdf`);
}

export async function buildReceipt(r: ReceiptInput, origin: string) {
  const doc = new jsPDF({ unit: "mm", format: "a5" });
  const W = doc.internal.pageSize.getWidth();
  doc.setFillColor(122, 52, 26);
  doc.rect(0, 0, W, 26, "F");
  doc.setFillColor(233, 185, 73);
  doc.rect(0, 26, W, 1.2, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text("WhiteDon", 12, 12);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  const title = r.kind === "zakat" ? "Zakat receipt" : r.kind === "sadaqah" ? "Sadaqah receipt" : r.kind === "faith" ? `${r.label ?? "Faith giving"} receipt` : "Donation receipt";
  doc.text(title, 12, 19);
  doc.text(new Date(r.at * 1000).toLocaleString("en-GB", { timeZone: "UTC" }) + " UTC", W - 12, 19, { align: "right" });

  let y = 38;
  const row = (label: string, value: string, mono = false) => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(120, 100, 90);
    doc.text(label.toUpperCase(), 12, y);
    doc.setTextColor(30, 20, 16);
    doc.setFont(mono ? "courier" : "helvetica", "normal");
    doc.setFontSize(mono ? 8 : 10.5);
    const lines = doc.splitTextToSize(value, W - 24);
    doc.text(lines, 12, y + 5);
    y += 6 + lines.length * (mono ? 3.6 : 4.6) + 3;
  };
  row("Amount", money(r.amount));
  if (r.year) row(r.year.label, `${money(r.year.zakat)} zakat${r.year.sadaqah ? ` + ${money(r.year.sadaqah)} sadaqah` : ""}, split over ${r.year.splits} campaigns`);
  row("Type", r.kind === "zakat" ? "Zakat (paid with the intention of zakat; niyyah confirmed before signing)" : r.kind === "sadaqah" ? "Sadaqah (voluntary charity)" : r.kind === "faith" ? r.label ?? "Faith-based gift" : "Donation to a campaign vault");
  if (r.madhhab) row("Madhhab chosen", r.madhhab);
  if (r.campaign) row("Campaign", r.campaign);
  row("Donor wallet", r.donor, true);
  if (r.receipt) row("Receipt account on Solana", r.receipt, true);
  if (r.tx) row("Solana transaction", r.tx, true);

  const ref = r.tx ?? r.receipt;
  const qrTarget = ref ? `${origin}/track/${ref}` : origin;
  const qr = await QRCode.toDataURL(qrTarget, { margin: 1, width: 300 });
  const qy = Math.max(y + 2, 118);
  doc.addImage(qr, "PNG", 12, qy, 34, 34);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(30, 20, 16);
  doc.text(doc.splitTextToSize("Scan to see where this money went, step by step, with every Solana transaction.", W - 62), 50, qy + 6);
  if (ref) {
    doc.setTextColor(122, 52, 26);
    doc.textWithLink("Open in the Solana explorer", 50, qy + 20, { url: r.tx ? explorer("tx", r.tx) : explorer("address", r.receipt!) });
  }
  doc.setTextColor(120, 100, 90);
  doc.setFontSize(7.5);
  const foot = "Not a tax receipt. This is a Solana DEVNET demo: no real money moved. The receipt account above is the proof of the gift; anyone can verify it on the public ledger.";
  doc.text(doc.splitTextToSize(foot, W - 24), 12, doc.internal.pageSize.getHeight() - 14);
  return doc;
}
