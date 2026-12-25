"use client";
// "Check the fingerprint": fetch the file the page links to, compute its SHA-256 in this browser and
// compare it with the hash written on Solana. No server takes part in the comparison.
import { useState } from "react";
import { deliveryPhoto, invoiceFile, SAMPLE_PHOTO } from "@/lib/samples";
import { sha256Hex } from "@/lib/memo";
import type { InvoiceView } from "@/lib/chain";

export function FingerprintCheck({ href, onChain }: { href: string; onChain: string }) {
  const [r, setR] = useState<{ sha: string; ok: boolean } | "busy" | "error" | null>(null);
  async function check() {
    setR("busy");
    try {
      const f = await fetch(href, { cache: "no-store" });
      if (!f.ok) throw new Error();
      const sha = await sha256Hex(await f.arrayBuffer());
      setR({ sha, ok: sha === onChain });
    } catch {
      setR("error");
    }
  }
  if (r === null || r === "busy" || r === "error")
    return (
      <>
        <button type="button" className="linkish note" disabled={r === "busy"} onClick={check}>{r === "busy" ? "Hashing the file…" : "Check the fingerprint"}</button>
        {r === "error" && <span className="note">The file could not be read. Try again.</span>}
      </>
    );
  return (
    <span className="fp-result" role="status">
      <span className={`chip ${r.ok ? "ok" : "bad"}`}>{r.ok ? "✓ Same file as on Solana" : "Does not match"}</span>
      <span className="note mono">file {r.sha.slice(0, 16)}…</span>
      <span className="note mono">chain {onChain.slice(0, 16)}…</span>
    </span>
  );
}

/** Links to an invoice's hosted file, with its check. Nothing is shown when the site has no file. */
export function InvoiceProof({ inv }: { inv: InvoiceView }) {
  const file = invoiceFile(inv);
  if (!file) return null;
  return (
    <div className="row wrap note" style={{ gap: 10 }}>
      <a className="x" href={file} target="_blank" rel="noreferrer">Open the sample invoice</a>
      <FingerprintCheck href={file} onChain={inv.hash} />
    </div>
  );
}
export function PhotoProof({ sha256 }: { sha256: string }) {
  const file = deliveryPhoto(sha256);
  if (!file) return null;
  return (
    <div className="row wrap note" style={{ gap: 10 }}>
      <a className="x" href={file} target="_blank" rel="noreferrer" title={SAMPLE_PHOTO.caption}>Open the sample photo</a>
      <FingerprintCheck href={file} onChain={sha256} />
    </div>
  );
}
