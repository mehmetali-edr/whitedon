"use client";
// "Download receipt (PDF)" for one donation receipt account. The PDF is made in the browser.
import { useState } from "react";
import { metaById } from "@/lib/catalog";
import { KIND_LABEL } from "@/lib/faith";
import { useChain } from "@/lib/useChain";
import type { ReceiptInput } from "@/lib/receiptPdf";
import { Glyph } from "./Glyph";

export default function ReceiptButton({ receipt, tx, extra }: { receipt: string; tx?: string; extra?: Partial<ReceiptInput> }) {
  const { state } = useChain();
  const [busy, setBusy] = useState(false);
  const d = state?.donations.find((x) => x.pda === receipt);
  if (!d) return null;
  return (
    <button className="linkish x note" disabled={busy} onClick={async () => {
      setBusy(true);
      try {
        const { downloadReceipt } = await import("@/lib/receiptPdf");
        await downloadReceipt({
          kind: d.kind === "zakat" ? "zakat" : d.kind === "faith" ? "faith" : "donation",
          label: KIND_LABEL[d.kindId]?.en,
          amount: d.amount,
          donor: d.donor,
          campaign: metaById(d.campaign)?.title,
          receipt: d.pda,
          tx,
          at: d.time,
          ...extra,
        });
      } finally {
        setBusy(false);
      }
    }}>{busy ? "Making PDF…" : <><Glyph name="download" size={13} /> Receipt (PDF)</>}</button>
  );
}
