"use client";
import Link from "next/link";
import VerifyFile from "@/components/VerifyFile";
import { useEvidence } from "@/lib/useEvidence";
import { explorer } from "@/lib/chain";
import { campaignName } from "@/components/Bits";
import { Glyph } from "@/components/Glyph";

export default function VerifyPage() {
  const ev = useEvidence();
  const recent = (ev ?? []).slice().sort((a, b) => b.at - a.at).slice(0, 10);
  return (
    <>
      <div className="section-title page-hero">
        <div>
          <h1 style={{ fontSize: 30 }}>Is this the invoice that was paid?</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 700 }}>
            Every invoice file and delivery photo is fingerprinted (SHA-256) and the fingerprint is put on Solana: in the invoice account itself, or in a memo the charity signs. Check any copy you are given against it. Nothing is uploaded.
          </p>
        </div>
      </div>
      <div className="c-grid" style={{ marginTop: 0 }}>
        <VerifyFile />
        <aside className="card pad grid" style={{ gap: 10, alignContent: "start" }}>
          <h3 style={{ fontSize: 18 }}>How it works</h3>
          <ol className="try-links note">
            <li>Your browser computes the file&apos;s SHA-256. One changed byte gives a different hash.</li>
            <li>We look the hash up among invoice accounts and memo anchors on Solana devnet.</li>
            <li>A match links to the transaction and the wallet that signed it.</li>
          </ol>
          <h3 style={{ fontSize: 16, marginTop: 6 }}>Recently anchored</h3>
          {ev && !recent.length && <div className="note">No files yet. Attach one when you <Link className="x" href="/review">submit an invoice</Link>.</div>}
          {recent.map((e) => (
            <div key={e.id} className="li">
              <div>
                <b><Glyph name={e.kind === "invoice" ? "receipt" : "camera"} size={14} /> {e.kind === "invoice" ? "Invoice" : "Delivery photo"}</b>{e.withdrawn ? " · withdrawn" : ""}
                <div className="note mono">{e.sha256.slice(0, 18)}… · {campaignName(e.campaign)}</div>
              </div>
              {e.anchorTx && <a className="x note" href={explorer("tx", e.anchorTx)} target="_blank" rel="noreferrer">tx ↗</a>}
            </div>
          ))}
        </aside>
      </div>
    </>
  );
}
