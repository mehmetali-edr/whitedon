"use client";
// The moment of decision, made visible: a rubber-stamp overlay after a veto
// or a payout. Purely visual; the transaction already happened.
import { useEffect } from "react";
import { TxLink } from "./Bits";

export type StampData = { kind: "veto" | "paid" | "approved"; amount: string; line: string; sig?: string } | null;

export default function Stamp({ data, onDone }: { data: StampData; onDone: () => void }) {
  useEffect(() => {
    if (!data) return;
    const id = setTimeout(onDone, 4200);
    return () => clearTimeout(id);
  }, [data, onDone]);
  if (!data) return null;
  const word = data.kind === "veto" ? "VETOED" : data.kind === "paid" ? "PAID" : "APPROVED";
  const sub =
    data.kind === "veto"
      ? `${data.amount} stays in the vault`
      : data.kind === "paid"
        ? `${data.amount} sent to the supplier`
        : "Signature recorded on chain";
  return (
    <div className={`stamp-overlay ${data.kind}`} onClick={onDone} role="status">
      <div className="stamp-card">
        <div className="stamp" translate="no">{word}</div>
        <div className="stamp-sub">{sub}</div>
        <div className="stamp-line">{data.line}</div>
        {data.sig && <div onClick={(e) => e.stopPropagation()}><TxLink sig={data.sig} label="View on Solana Explorer" /></div>}
      </div>
    </div>
  );
}
