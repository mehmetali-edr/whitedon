"use client";
// One card payment (test): its state, the four steps with their evidence, the money, and the test record.
import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import QRCode from "qrcode";
import { filsText, methodName, type Method, type PayEvent, type PayState, type Step, type Terms } from "@/lib/payments/model";

type View = {
  id: string; provider: "ngenius" | "simulated"; method: Method; resumeUrl: string | null; state: PayState; review?: string; receiptNo?: string; paidAt?: number; terms: Terms;
  amounts: { gross: number; refunded: number; kept: number; fee: number; net: number };
  steps: { key: string; title: string; done: Step | null; waiting: string }[];
  events: PayEvent[]; createdAt: number; testControls: boolean; checkError?: string;
};

const STATE: Record<PayState, string> = {
  pending: "Waiting for the payment", succeeded: "Paid", failed: "The payment failed", cancelled: "Cancelled",
  refunded_partial: "Paid, partly refunded", refunded: "Refunded in full", chargeback: "Charged back by the card holder's bank",
  unknown: "Not known yet", needs_review: "Needs review",
};
const when = (s: number) => new Date(s * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

export default function PaymentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [v, setV] = useState<View | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [refund, setRefund] = useState("200");

  const load = useCallback(() => fetch(`/api/payments/${encodeURIComponent(id)}`, { cache: "no-store" }).then(async (r) => {
    const j = await r.json();
    if (r.ok) { setV(j); setErr(null); } else setErr(j.error);
  }).catch(() => setErr("The server could not be reached.")), [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (v?.state !== "pending" && v?.state !== "unknown") return;
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [v?.state, load]);
  useEffect(() => { QRCode.toDataURL(location.href, { margin: 1, width: 160 }).then(setQr, () => setQr(null)); }, []);

  const control = async (action: string, fils?: number) => {
    setBusy(true);
    const j = await fetch(`/api/payments/${encodeURIComponent(id)}/test`, { method: "POST", body: JSON.stringify({ action, fils }) }).then((r) => r.json()).catch(() => ({ error: "The server could not be reached." }));
    setBusy(false);
    if (j.error) setErr(j.error);
    load();
  };

  if (err && !v) return <div className="card pad note">{err} <Link className="x" href="/pay-card">Card giving</Link></div>;
  if (!v) return <div className="card pad note">Checking the payment…</div>;
  const a = v.amounts;
  const paidOk = v.state === "succeeded" || v.state === "refunded_partial";
  return (
    <>
      <div className="section-title page-hero">
        <div>
          <h1 style={{ fontSize: 28 }}>{STATE[v.state]} <span className="chip warn" style={{ verticalAlign: "middle" }}>Test</span></h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 700 }}>{v.terms.purpose === "zakat" ? "Zakat" : "Sadaqah"} by {methodName(v.method)} to {v.terms.recipient} (sample), for “{v.terms.title}”. Tracking reference <span className="mono">{v.id}</span>.</p>
        </div>
      </div>
      <div className="c-grid">
        <section className="card pad grid" style={{ gap: 12 }}>
          <h2 style={{ fontSize: 19 }}>Where it is</h2>
          {v.resumeUrl && <div className="verdict fair row between wrap" style={{ gap: 8 }}><span>{v.method === "aani" ? "Waiting for the approval in the bank app. This is the same request: nothing is charged twice." : "Waiting for the payment page. This is the same order: nothing is charged twice."}</span><Link className="btn sm" href={v.resumeUrl}>{v.method === "aani" ? "Open the request again" : "Open the payment page again"}</Link></div>}
          <ol className="track">
            {v.steps.map((s) => (
              <li key={s.key} className={s.done ? "ok" : ""}>
                <span className="track-dot">{s.done ? "✓" : "•"}</span>
                <div>
                  <b>{s.title}</b>
                  {s.done ? <div className="note">{s.done.evidence} · {s.done.source} · {when(s.done.at)}</div> : <div className="note">{s.waiting}</div>}
                </div>
              </li>
            ))}
          </ol>
          {v.review && <div className="note" style={{ color: "var(--warn)" }}>Kept for review: {v.review}. No record is issued until someone checks it.</div>}
          {v.checkError && <div className="note" style={{ color: "var(--warn)" }}>The provider could not be checked just now ({v.checkError}). The state above is the last one read.</div>}
          <div className="note">“Delivered” is shown only with a delivery record. In this test the later steps move only with the test controls below.</div>
        </section>
        <aside className="card pad grid" style={{ gap: 10 }}>
          <h2 style={{ fontSize: 19 }}>The money</h2>
          <table className="note" style={{ width: "100%" }}>
            <tbody>
              <tr><td>Paid by {v.method === "aani" ? "Aani" : "card"}</td><td style={{ textAlign: "right" }}>{filsText(a.gross)}</td></tr>
              {a.refunded > 0 && <tr><td>Refunded</td><td style={{ textAlign: "right" }}>− {filsText(a.refunded)}</td></tr>}
              <tr><td>Fee: {v.terms.feeNote}</td><td style={{ textAlign: "right" }}>{v.method === "aani" ? "not known yet" : `− ${filsText(a.fee)}`}</td></tr>
              <tr><td><b>To the charity</b></td><td style={{ textAlign: "right" }}><b>{filsText(paidOk ? a.net : 0)}</b></td></tr>
            </tbody>
          </table>
          <div className="note">Not a Solana donation: it is not in the campaign&apos;s vault or its totals on Solana, and it is not linked to a zakat period in a zakat wallet.</div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {qr && <img src={qr} alt="QR code for this test payment page" width={160} height={160} style={{ background: "#fff", borderRadius: 8, padding: 6 }} />}
          <div className="note">Test: this QR opens this page.</div>
        </aside>
      </div>
      {v.receiptNo && (
        <section className="card pad grid" style={{ gap: 8, marginTop: 16 }}>
          <div className="row between"><h2 style={{ fontSize: 19 }}>Test payment record</h2><span className="chip warn">Test</span></div>
          <div className="note">Record {v.receiptNo} · {v.paidAt ? when(v.paidAt) : ""} · {filsText(a.gross)} as {v.terms.purpose} to {v.terms.recipient} for “{v.terms.title}”. {v.provider === "simulated" ? "Made with the simulated payment page: no money moved." : "Read from the payment provider."} This is not the charity&apos;s official receipt.</div>
          <button className="btn ghost sm" style={{ justifySelf: "start" }} onClick={() => print()}>Print or save as PDF</button>
        </section>
      )}
      {v.testControls && (
        <section className="card pad grid" style={{ gap: 8, marginTop: 16 }}>
          <div className="row between"><h2 style={{ fontSize: 19 }}>Test controls</h2><span className="chip warn">Preview only</span></div>
          <div className="note">These act on the simulated provider only, to show how the page follows each case. They do not exist in production.</div>
          <div className="row wrap" style={{ gap: 8 }}>
            <button className="btn ghost sm" disabled={busy || !paidOk || !!v.steps[1].done} onClick={() => control("settle")}>Settle to the charity</button>
            <button className="btn ghost sm" disabled={busy || !v.steps[1].done || !!v.steps[2].done} onClick={() => control("allocate")}>Allocate to the scholarship</button>
            <button className="btn ghost sm" disabled={busy || !v.steps[2].done || !!v.steps[3].done} onClick={() => control("deliver")}>Record the delivery</button>
          </div>
          <div className="row wrap" style={{ gap: 8 }}>
            <label className="note">Refund AED <input className="input" style={{ maxWidth: 90 }} inputMode="decimal" value={refund} onChange={(e) => setRefund(e.target.value)} /></label>
            <button className="btn ghost sm" disabled={busy || !paidOk} onClick={() => control("refund", Math.round(Number(refund) * 100))}>Refund part</button>
            <button className="btn ghost sm" disabled={busy || !paidOk} onClick={() => control("refund_all")}>Refund all</button>
            <button className="btn ghost sm" disabled={busy || !paidOk} onClick={() => control("chargeback")}>Chargeback</button>
          </div>
          {err && <div className="note" style={{ color: "var(--warn)" }}>{err}</div>}
        </section>
      )}
      <details className="card pad" style={{ marginTop: 16 }}>
        <summary className="x" style={{ cursor: "pointer" }}>What happened, step by step</summary>
        <ul className="note" style={{ margin: "8px 0 0", paddingLeft: 18 }}>
          {v.events.map((e, i) => <li key={i}>{when(e.at)} · {e.source} · {e.note}</li>)}
        </ul>
      </details>
    </>
  );
}
