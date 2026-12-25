"use client";
// Anyone can check a file against the record: the hash is computed in this browser (the file is
// never uploaded), then compared with the hash on Solana (invoice account or memo transaction).
import { useState } from "react";
import { explorer, short } from "@/lib/chain";
import { sha256File } from "@/lib/memo";

type Result = {
  sha256: string;
  found: boolean;
  campaignTitle: string | null;
  evidence: { kind: string; name: string; stage?: string; withdrawn?: { reason: string }; anchorTx: string | null; signerLabel?: string; at: number } | null;
  invoice: { pda: string; description: string } | null;
  delivery: { pda: string; description: string } | null;
  onChain: { memoMatches: boolean; signers: string[]; at: number } | null;
};

export default function VerifyFile({ compact = false }: { compact?: boolean }) {
  const [r, setR] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [drag, setDrag] = useState(false);
  const check = async (f?: File | null) => {
    if (!f) return;
    setBusy(true);
    setErr("");
    setR(null);
    try {
      const sha = await sha256File(f);
      const j = await fetch("/api/evidence/verify?sha256=" + sha).then((x) => x.json());
      if (j.error) throw new Error(j.error);
      setR(j);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const ok = r?.found && (r.invoice || r.delivery || r.onChain?.memoMatches);
  const what = r?.evidence?.kind === "delivery" || (r?.delivery && !r.invoice) ? "Delivery photo" : "Invoice";
  return (
    <section className="card pad grid" style={{ gap: 10 }}>
      <h2 style={{ fontSize: 19 }}>Verify a file</h2>
      {!compact && (
        <div className="note">
          Have an invoice or a delivery photo? Choose it here. Its SHA-256 is computed in your browser (the file is not uploaded) and compared with the hash the charity put on Solana.
        </div>
      )}
      <label
        className="card pad"
        style={{ boxShadow: "none", border: `1px dashed ${drag ? "var(--brand)" : "var(--line, #d9cbb8)"}`, textAlign: "center", cursor: "pointer" }}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); check(e.dataTransfer.files?.[0]); }}
      >
        <input type="file" style={{ display: "none" }} onChange={(e) => check(e.target.files?.[0])} />
        {busy ? "Checking…" : "Drop a file here or click to choose"}
      </label>
      {err && <div className="note" style={{ color: "var(--bad)" }}>{err}</div>}
      {r && (
        <div className="grid" style={{ gap: 6 }}>
          <div className="mono note" style={{ wordBreak: "break-all", fontSize: 11 }}>sha256 {r.sha256}</div>
          {ok ? (
            <>
              <span className="chip ok" style={{ justifySelf: "start" }}>Match: this is the exact file on record</span>
              <div className="note">
                {what}{r.evidence ? ` “${r.evidence.name}”` : ""}{r.invoice ?? r.delivery ? ` for ${(r.invoice ?? r.delivery)!.description}` : ""} · {r.campaignTitle}
                {r.evidence?.withdrawn ? ` · later withdrawn by the charity: “${r.evidence.withdrawn.reason}”` : ""}
                {r.onChain ? `. Signed on Solana by ${r.onChain.signers.map(short).join(", ")} on ${new Date(r.onChain.at * 1000).toISOString().slice(0, 10)}.` : "."}
              </div>
              <div className="row wrap" style={{ gap: 12 }}>
                {r.evidence?.anchorTx && <a className="x note" href={explorer("tx", r.evidence.anchorTx)} target="_blank" rel="noreferrer">See the transaction ✓</a>}
                {r.invoice && <a className="x note" href={explorer("address", r.invoice.pda)} target="_blank" rel="noreferrer">See the invoice account ✓</a>}
                {r.delivery && <a className="x note" href={explorer("address", r.delivery.pda)} target="_blank" rel="noreferrer">See the delivery confirmation ✓</a>}
              </div>
            </>
          ) : r.found ? (
            <span className="chip warn" style={{ justifySelf: "start" }}>On record, but its Solana anchor could not be confirmed right now</span>
          ) : (
            <span className="chip bad" style={{ justifySelf: "start" }}>No match: this file is not on record (one changed byte gives a different hash)</span>
          )}
        </div>
      )}
    </section>
  );
}
