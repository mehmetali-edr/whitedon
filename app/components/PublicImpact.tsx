"use client";
// Public impact: totals for everyone, each backed by something on Solana you can open
// (vaults, invoice accounts, the Auditor's verdict, delivery photo anchors, org approvals).
import Link from "next/link";
import { explorer, short, usd } from "@/lib/chain";
import { useChain } from "@/lib/useChain";
import { useEvidence } from "@/lib/useEvidence";
import { publicTotals } from "@/lib/publicTotals";
import { deliveryPhoto } from "@/lib/samples";
import { campaignName } from "./Bits";
import { Glyph } from "./Glyph";

export default function PublicImpact() {
  const { state } = useChain();
  const ev = useEvidence();
  if (!state) return null;
  const t = publicTotals(state);
  const paid = t.paid;
  const mine = new Set(t.invoices.map((i) => i.pda));
  const photos = (ev ?? []).filter((e) => e.kind === "delivery" && !e.withdrawn && mine.has(e.invoice ?? ""));
  const deliveries = t.invoices.flatMap((i) => i.deliveries ?? []);

  return (
    <section className="grid" style={{ gap: 14, marginTop: 28 }}>
      <div className="section-title" style={{ margin: 0 }}>
        <div>
          <h2 style={{ fontSize: 24 }}>Every number has a proof</h2>
          <p className="muted" style={{ margin: "6px 0 0", maxWidth: 680 }}>Totals of the six sample campaigns in test dollars, read from Solana devnet. Demo replays, sandbox runs and the archive are not counted. Open any line to check it yourself.</p>
        </div>
      </div>
      <div className="kpis">
        <div><span className="note">Given</span><b>{usd(t.raised)}</b><span className="note">test dollars, {t.donations.length} receipt accounts</span></div>
        <div><span className="note">Zakat</span><b>{usd(t.zakat)}</b><span className="note">kept apart, zakat-category campaigns only · {t.zakatSpent === null ? "zakat spent: not known (a zakat ledger could not be read)" : `${usd(t.zakatSpent)} spent from zakat (zakat ledgers)`}</span></div>
        <div><span className="note">Paid to test suppliers</span><b style={{ color: "var(--ok)" }}>{usd(t.paidUsd)}</b><span className="note">{paid.length} invoices, all signed</span></div>
        <div><span className="note">Stopped by veto</span><b style={{ color: "var(--bad)" }}>{usd(t.vetoedUsd)}</b><span className="note">{t.vetoed.length} {t.vetoed.length === 1 ? "invoice" : "invoices"}; money stayed in the vault</span></div>
        <div><span className="note">Held right now</span><b>{t.heldNow}</b><span className="note">{t.flagged} flagged by the AI Auditor so far</span></div>
        <div><span className="note">Deliveries confirmed</span><b>{deliveries.length}</b><span className="note">by a test witness, on chain</span></div>
      </div>
      <div className="card pad grid" style={{ gap: 8 }}>
        <h3 style={{ fontSize: 17 }}>Latest payouts and their proofs</h3>
        <div className="org-scroll">
          <table className="org-table">
            <thead><tr><th>Paid for</th><th>Amount</th><th>Invoice account</th><th>Auditor</th><th>Supplier wallet</th><th>Delivery</th></tr></thead>
            <tbody>
              {paid.slice(0, 10).map((i) => {
                const p = photos.find((e) => e.invoice === i.pda);
                const d = i.deliveries?.[0];
                return (
                  <tr key={i.pda}>
                    <td>{i.description}<div className="note">{campaignName(i.campaign)}</div></td>
                    <td>{usd(i.amount, 2)}</td>
                    <td><a className="x mono" href={explorer("address", i.pda)} target="_blank" rel="noreferrer">{short(i.pda)}</a></td>
                    <td>{i.note?.tx ? <a className="x" href={explorer("tx", i.note.tx)} target="_blank" rel="noreferrer">risk {i.aiScore} ↗</a> : `risk ${i.aiScore}`}</td>
                    <td><a className="x mono" href={explorer("address", i.payee)} target="_blank" rel="noreferrer">{short(i.payee)}</a></td>
                    <td>{d ? <><a className="x" href={explorer("address", d.pda)} target="_blank" rel="noreferrer">{d.count} received ↗</a>{deliveryPhoto(d.photo) && <> · <a className="x" href={deliveryPhoto(d.photo)!} target="_blank" rel="noreferrer">sample photo</a></>}</> : p?.anchorTx ? <a className="x" href={explorer("tx", p.anchorTx)} target="_blank" rel="noreferrer"><Glyph name="camera" size={14} label="delivery photo on Solana" /> ↗</a> : "–"}</td>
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
