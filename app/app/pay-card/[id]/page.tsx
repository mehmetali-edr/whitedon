"use client";
// One card payment (test): its state, the four steps with their evidence, the money, and the test record.
import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { nextFor } from "@/lib/payments/next";
import { requeryDelay } from "@/lib/payments/ngeniusModel";
import { SharePanel } from "@/components/ShareTrack";
import PracticeMatch from "@/components/PracticeMatch";
import SettlementPanel, { type SimView } from "@/components/SettlementPanel";
import ReceiptShares from "@/components/ReceiptShares";
import type { TimelineEvent } from "@/lib/settlement/model";
import { filsText, joinAmounts, methodName, type Method, type PayEvent, type PayState, type Step, type Terms } from "@/lib/payments/model";

type View = {
  id: string; provider: "ngenius" | "simulated" | "tap"; method: Method; resumeUrl: string | null; state: PayState; review?: string; reason?: string; receiptNo?: string; paidAt?: number; terms: Terms;
  amounts: { gross: number; refunded: number; kept: number; fee: number; net: number };
  steps: { key: string; title: string; done: Step | null; waiting: string }[];
  events: PayEvent[]; createdAt: number; testControls: boolean; refundControls?: boolean; checkError?: string; mine?: boolean;
  mode?: "aed_only" | "settlement_sim"; settlement?: SimView | null; duplicateOf?: string | null; canRetry?: boolean; timeline?: TimelineEvent[];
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
  const [busy, setBusy] = useState(false);
  const [refund, setRefund] = useState("200");

  const load = useCallback(() => fetch(`/api/payments/${encodeURIComponent(id)}`, { cache: "no-store" }).then(async (r) => {
    const j = await r.json();
    if (r.ok) { setV(j); setErr(null); } else setErr(j.error);
  }).catch(() => setErr("The server could not be reached.")), [id]);
  useEffect(() => { load(); }, [load]);
  // a settlement still on its way is looked at again (each look resumes it on the server)
  const settling = v?.mode === "settlement_sim" && !!v.settlement?.state && !v.settlement.blocked && !["verified", "needs_review"].includes(v.settlement.state) && (v.state === "succeeded");
  // B2: open orders are asked again on a bounded schedule (5 s, then 15 s, then by hand)
  const [polls, setPolls] = useState(0);
  const open = v?.state === "pending" || v?.state === "unknown" || settling;
  const delay = open ? requeryDelay(polls) : null;
  useEffect(() => {
    if (delay === null) return;
    const t = setTimeout(() => { setPolls((n) => n + 1); load(); }, delay);
    return () => clearTimeout(t);
  }, [delay, polls, load]);

  const requote = async () => {
    setBusy(true);
    const j = await fetch(`/api/payments/${encodeURIComponent(id)}/settlement`, { method: "POST", body: JSON.stringify({ action: "requote" }) }).then((r) => r.json()).catch(() => ({ error: "The server could not be reached." }));
    setBusy(false);
    if (j.error) setErr(j.error);
    load();
  };
  // the same donation again: the server checks the last attempt with the provider first
  const retry = async () => {
    setBusy(true);
    const j = await fetch(`/api/payments/${encodeURIComponent(id)}/retry`, { method: "POST", body: JSON.stringify({}) }).then((r) => r.json()).catch(() => ({ error: "The server could not be reached." }));
    setBusy(false);
    if (j.error) return setErr(j.error);
    location.href = j.payUrl;
  };
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(location.origin), []);

  const control = async (action: string, fils?: number) => {
    setBusy(true);
    const j = await fetch(`/api/payments/${encodeURIComponent(id)}/test`, { method: "POST", body: JSON.stringify({ action, fils }) }).then((r) => r.json()).catch(() => ({ error: "The server could not be reached." }));
    setBusy(false);
    if (j.error) setErr(j.error);
    load();
  };

  if (err && !v) return (
    <div className="card pad grid" style={{ gap: 10, maxWidth: 560, margin: "40px auto" }}>
      <div className="row between"><b>Test payment not found</b><span className="chip warn">Test</span></div>
      <div className="note">{err === "No such test payment." ? "There is no test payment with this reference. Check the link you were given; references are long and exact." : err}</div>
      <div className="row wrap" style={{ gap: 8 }}><Link className="btn" href="/pay-card">Start a test payment</Link><Link className="btn ghost" href="/zakat">Back to zakat</Link></div>
    </div>
  );
  if (!v) return <div className="card pad note" style={{ maxWidth: 560, margin: "40px auto" }}>Checking the payment with the provider…</div>;
  const a = v.amounts;
  const paidOk = v.state === "succeeded" || v.state === "refunded_partial";
  const nx = nextFor({ state: v.state, method: v.method, kept: a.kept, reason: v.reason, closesItself: v.provider === "tap", testControls: v.testControls, resumable: !!v.resumeUrl, settled: !!v.steps[1].done, allocated: !!v.steps[2].done, delivered: !!v.steps[3].done });
  // fix 7: a simulation payment has ONE timeline (below) and one money table; the AED-only steps are not shown
  const simMode = v.mode === "settlement_sim";
  const SIM_NEXT: Record<string, string> = { planned: "Paid. Next, the settlement partner (simulation) funds the campaign vault.", signed: "The partner's transaction is signed and being sent.", submitted: "The partner's transaction is on its way to Solana.", confirmed: "It landed on Solana; WhiteDon checks it once it is final.", verified: "Done: the full converted amount is in the campaign vault, checked on chain. The campaign's own steps follow below.", needs_review: "Kept for review: see the settlement below." };
  const simText = simMode && paidOk ? (v.settlement?.blocked ? `Waiting: ${v.settlement.blocked}` : SIM_NEXT[v.settlement?.state ?? "planned"]) : null;
  const act = simText ? null : nx.action;
  // a payment that ended without money reaching the charity: no step is still waiting
  const closed = ["failed", "cancelled", "refunded", "chargeback", "needs_review"].includes(v.state);
  // in the demo, the step that the test controls move next
  const demoStep = v.testControls && paidOk ? v.steps.findIndex((s, i) => i > 0 && !s.done) : -1;
  const DEMO_BUTTON = ["", "Settle to the charity", "Allocate to the campaign", "Record the delivery"];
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
          <div className={`verdict ${nx.tone === "hold" ? "hold" : "fair"} row between wrap`} role="status" style={{ gap: 8 }}>
            <span><b>Next:</b> {simText ?? nx.text}</span>
            {act?.kind === "resume" && v.resumeUrl && <Link className="btn sm" href={v.resumeUrl}>{act.label}</Link>}
            {act?.kind === "retry" && (v.canRetry ? <button className="btn sm" disabled={busy} onClick={retry}>Try again (the same donation)</button> : <Link className="btn sm" href="/pay-card">{act.label}</Link>)}
            {v.provider === "tap" && v.state === "pending" && <Link className="btn ghost sm" href="/pay-card?sim=1">Use the simulated card instead (new order)</Link>}
            {act?.kind === "zakat" && <Link className="btn sm" href="/zakat">{act.label}</Link>}
            {act?.kind === "recheck" && <button className="btn sm" onClick={() => load()}>{act.label}</button>}
            {act?.kind === "controls" && <a className="btn sm" href="#test-controls">{act.label}</a>}
          </div>
          {simMode ? <div className="note">Each step, with its source, is in the timeline below.</div> : <ol className="track">
            {v.steps.map((s, i) => (
              <li key={s.key} className={s.done ? "ok" : ""}>
                <span className="track-dot">{s.done ? "✓" : "•"}</span>
                <div>
                  <b>{s.title}</b>
                  {s.done ? <div className="note">{s.done.evidence} · {s.done.source} · {when(s.done.at)}{"ref" in s.done && s.done.ref ? <details><summary>Provider reference</summary><span className="mono">{String(s.done.ref)}</span></details> : null}</div> : closed ? <div className="note">{s.key === "paid" ? "Not paid: nothing was taken." : "Will not happen for this payment."}</div> : <div className="note">{s.waiting}{i === demoStep && <> <span className="chip warn">Demo</span> press “{DEMO_BUTTON[i]}” below.</>}</div>}
                </div>
              </li>
            ))}
          </ol>}
          {v.review && <div className="note" style={{ color: "var(--warn)" }}>Why it is kept for review: {v.review}.</div>}
          {open && delay === null && <div className="row wrap note" style={{ gap: 8 }}>Still open after several checks. <button className="btn ghost sm" onClick={() => { setPolls(0); load(); }}>Check again</button></div>}
          {v.checkError && <div className="note" style={{ color: "var(--warn)" }}>The provider could not be checked just now ({v.checkError}). The state above is the last one read.</div>}
          {!simMode && <div className="note">“Delivered” is shown only with a delivery record. In this test the later steps move only with the test controls below.</div>}
        </section>
        <aside className="card pad grid" style={{ gap: 10 }}>
          <h2 style={{ fontSize: 19 }}>The money</h2>
          <table className="note" style={{ width: "100%" }}>
            <tbody>
              <tr><td>Paid by {v.method === "aani" ? "Aani" : "card"}</td><td style={{ textAlign: "right" }}>{filsText(a.gross)}</td></tr>
              {a.refunded > 0 && <tr><td>Refunded</td><td style={{ textAlign: "right" }}>{"−\u00a0" + filsText(a.refunded)}</td></tr>}
              {simMode ? <>
                <tr><td>Provider cost, borne by the sample charity (example, not taken from the gift)</td><td style={{ textAlign: "right" }}>{v.method === "aani" ? "not known yet" : filsText(a.fee)}</td></tr>
                <tr><td>Conversion cost (example)</td><td style={{ textAlign: "right" }}>{v.settlement?.quote ? filsText(v.settlement.quote.conversionCostFils) : "—"}</td></tr>
                <tr><td><b>To the campaign vault</b> (the full amount, test tokens)</td><td style={{ textAlign: "right" }}><b>{v.settlement?.quote ? "$" + (Number(v.settlement.quote.units) / 1e6).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 6 }) : "—"}</b></td></tr>
              </> : <>
                <tr><td>Fee: {joinAmounts(v.terms.feeNote)}</td><td style={{ textAlign: "right" }}>{v.method === "aani" ? "not known yet" : `−\u00a0${filsText(a.fee)}`}</td></tr>
                <tr><td><b>To the charity</b></td><td style={{ textAlign: "right" }}><b>{filsText(paidOk ? a.net : 0)}</b></td></tr>
              </>}
            </tbody>
          </table>
          {v.mode === "settlement_sim" ? <div className="note">Settlement simulation: after the payment was verified, the settlement partner (simulation) gives the full converted amount to the vault with test tokens. That gift is the partner&apos;s, not yours, and it is never counted as a second payment of yours. This payment is linked to a zakat period only if you count it toward your practice period below.</div> : <div className="note">AED only: not a Solana donation. It is not in the campaign&apos;s vault or its totals on Solana, and it is not linked to a zakat period unless you count it toward your practice period below.</div>}
          {v.duplicateOf && <div className="note" style={{ color: "var(--warn)" }}>A second real charge of the same donation: kept, in the review queue, and never funded.</div>}
        </aside>
      </div>
      {v.receiptNo && (
        <section className="card pad grid" style={{ gap: 8, marginTop: 16 }}>
          <div className="row between"><h2 style={{ fontSize: 19 }}>Test payment record</h2><span className="chip warn">Test</span></div>
          <div className="note">Record {v.receiptNo} · {v.paidAt ? when(v.paidAt) : ""} · {filsText(a.gross)} as {v.terms.purpose} to {v.terms.recipient} for “{v.terms.title}”. {v.provider === "simulated" ? "Made with the simulated payment page: no money moved." : v.provider === "tap" ? "Read from Tap in test mode, made with a test card: no real money moved." : "Read from the payment provider."} This is not the charity&apos;s official receipt.</div>
          <button className="btn ghost sm" style={{ justifySelf: "start" }} onClick={() => print()}>Print or save as PDF</button>
        </section>
      )}
      {v.timeline && <SettlementPanel sim={v.settlement ?? null} timeline={v.timeline} busy={busy} requote={requote} />}
      {v.mine && v.terms.purpose === "zakat" && <PracticeMatch id={v.id} completed={v.state === "succeeded"} />}
      {paidOk && origin && (
        <section className="card pad grid" style={{ gap: 10, marginTop: 16 }}>
          <div className="row between"><h2 style={{ fontSize: 19 }}>Share or keep this page</h2><span className="chip warn">Test</span></div>
          {v.mine ? <ReceiptShares id={v.id} title={v.terms.title} origin={origin} /> : <SharePanel url={`${origin}/pay-card/${v.id}`} title={v.terms.title} quiet={false} sees="this test payment: the campaign, the amount, how it was paid and each step with its evidence. Nothing about your wealth, a wallet or other gifts." />}
          <div className="row wrap" style={{ gap: 8 }}><Link className="btn ghost sm" href="/zakat">Back to zakat</Link><Link className="btn ghost sm" href="/pay-card">Make another test payment</Link></div>
        </section>
      )}
      {v.testControls && (
        <section id="test-controls" className="card pad grid" style={{ gap: 8, marginTop: 16, scrollMarginTop: 80 }}>
          <div className="row between"><h2 style={{ fontSize: 19 }}>Test controls</h2><span className="chip warn">Demo only</span></div>
          <div className="note">These record made-up evidence for the later steps (settlement, allocation, delivery), to show how the page follows each case. Only the browser that made this payment sees them, and they never touch a real payment.</div>
          {!simMode && <div className="row wrap" style={{ gap: 8 }}>
            <button className="btn ghost sm" disabled={busy || !paidOk || !!v.steps[1].done} onClick={() => control("settle")}>Settle to the charity</button>
            <button className="btn ghost sm" disabled={busy || !v.steps[1].done || !!v.steps[2].done} onClick={() => control("allocate")}>Allocate to the campaign</button>
            <button className="btn ghost sm" disabled={busy || !v.steps[2].done || !!v.steps[3].done} onClick={() => control("deliver")}>Record the delivery</button>
          </div>}
          {v.refundControls === false ? <div className="note">Refunds and chargebacks are shown on simulated payments only: this Tap test payment is not refunded from here.</div> : <div className="row wrap" style={{ gap: 8 }}>
            <label className="note">Refund AED <input className="input" style={{ maxWidth: 90 }} inputMode="decimal" value={refund} onChange={(e) => setRefund(e.target.value)} /></label>
            <button className="btn ghost sm" disabled={busy || !paidOk} onClick={() => control("refund", Math.round(Number(refund) * 100))}>Refund part</button>
            <button className="btn ghost sm" disabled={busy || !paidOk} onClick={() => control("refund_all")}>Refund all</button>
            <button className="btn ghost sm" disabled={busy || !paidOk} onClick={() => control("chargeback")}>Chargeback</button>
          </div>}
          {err && <div className="note" style={{ color: "var(--warn)" }}>{err}</div>}
        </section>
      )}
      <details className="card pad" style={{ marginTop: 16 }}>
        <summary className="x" style={{ cursor: "pointer" }}>What happened, step by step</summary>
        <ul className="note" style={{ margin: "8px 0 0", paddingLeft: 18 }}>
          {v.events.map((e, i) => <li key={i}>{when(e.at)} · {e.source} · {joinAmounts(e.note)}</li>)}
        </ul>
      </details>
    </>
  );
}
