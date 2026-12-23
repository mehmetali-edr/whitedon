"use client";
// Public impact: totals for everyone, each backed by something on Solana you can open
// (vaults, invoice accounts, the Auditor's verdict, delivery photo anchors, org approvals).
import Link from "next/link";
import { explorer, short, usd } from "@/lib/chain";
import { useChain } from "@/lib/useChain";
import { useEvidence } from "@/lib/useEvidence";
import { useOrgs } from "@/lib/useOrgs";
import { campaignName } from "./Bits";
import { Glyph } from "./Glyph";

export default function PublicImpact() {
  const { state } = useChain();
  const ev = useEvidence();
  const orgs = useOrgs();
  if (!state) return null;
  const given = state.donations.reduce((s, d) => s + d.amount, 0);
  const paid = state.invoices.filter((i) => i.status === "paid");
  const stopped = state.invoices.filter((i) => i.status === "vetoed");
  const held = state.invoices.filter((i) => i.aiHeld);
  const photos = (ev ?? []).filter((e) => e.kind === "delivery" && !e.withdrawn);
  const verified = Object.values(orgs?.orgs ?? {}).filter((o) => o.status === "verified");
  const zakat = state.donations.filter((d) => d.kind === "zakat").reduce((s, d) => s + d.amount, 0);

  return (
    <section className="grid" style={{ gap: 14, marginTop: 28 }}>
      <div className="section-title" style={{ margin: 0 }}>
        <div>
          <h2 style={{ fontSize: 24 }}>Every number has a proof</h2>
          <p className="muted" style={{ margin: "6px 0 0", maxWidth: 680 }}>Totals across all campaigns, read from Solana devnet. Open any line to check it yourself.</p>
        </div>
      </div>
      <div className="kpis">
        <div><span className="note">Given</span><b>{usd(given)}</b><span className="note">{state.donations.length} receipt accounts</span></div>
        <div><span className="note">Zakat</span><b>{usd(zakat)}</b><span className="note">kept apart, eligible causes only</span></div>
        <div><span className="note">Paid to suppliers</span><b style={{ color: "var(--ok)" }}>{usd(paid.reduce((s, i) => s + i.amount, 0))}</b><span className="note">{paid.length} invoices, all signed</span></div>
        <div><span className="note">Stopped by veto</span><b style={{ color: "var(--bad)" }}>{usd(stopped.reduce((s, i) => s + i.amount, 0))}</b><span className="note">{stopped.length} invoices; money stayed in vaults</span></div>
        <div><span className="note">Held by the AI Auditor</span><b>{held.length}</b><span className="note">needed every signer</span></div>
        <div><span className="note">Delivery photos</span><b>{photos.length}</b><span className="note">fingerprints signed on chain</span></div>
        <div><span className="note">Verified charities</span><b>{verified.length}</b><span className="note">desk-signed approvals</span></div>
      </div>
      <div className="card pad grid" style={{ gap: 8 }}>
        <h3 style={{ fontSize: 17 }}>Latest payouts and their proofs</h3>
        <div className="org-scroll">
          <table className="org-table">
            <thead><tr><th>Paid for</th><th>Amount</th><th>Invoice account</th><th>Auditor</th><th>Supplier wallet</th><th>Photo</th></tr></thead>
            <tbody>
              {paid.slice(0, 10).map((i) => {
                const p = photos.find((e) => e.invoice === i.pda);
                return (
                  <tr key={i.pda}>
                    <td>{i.description}<div className="note">{campaignName(i.campaign)}</div></td>
                    <td>{usd(i.amount, 2)}</td>
                    <td><a className="x mono" href={explorer("address", i.pda)} target="_blank" rel="noreferrer">{short(i.pda)}</a></td>
                    <td>{i.note?.tx ? <a className="x" href={explorer("tx", i.note.tx)} target="_blank" rel="noreferrer">risk {i.aiScore} ↗</a> : `risk ${i.aiScore}`}</td>
                    <td><a className="x mono" href={explorer("address", i.payee)} target="_blank" rel="noreferrer">{short(i.payee)}</a></td>
                    <td>{p?.anchorTx ? <a className="x" href={explorer("tx", p.anchorTx)} target="_blank" rel="noreferrer"><Glyph name="camera" size={14} label="delivery photo on Solana" /> ↗</a> : "–"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="note">Have the invoice or photo file? <Link className="x" href="/verify">Check it against its fingerprint →</Link></div>
      </div>
    </section>
  );
}
