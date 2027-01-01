"use client";
// B4: bank transfer (test). A unique reference, a synthetic statement and the review queue. AED only:
// no vault change, no zakat period change, no real bank. Not in the main menu.
import { useState } from "react";
import Link from "next/link";
import { TEST_BANK_NOTE, TEST_IBAN } from "@/lib/payments/iban";

type Line = { id: string; date: string; amountFils: number; currency: string; text: string };
type Transfer = { ref: string; amountFils: number; title: string; recipient: string; purpose: string; matched?: string };
const CAMPAIGNS = [["engineering-scholarships", "Scholarships for 40 engineering students"], ["earthquake-relief", "Earthquake relief"]];
const aed = (f: number) => "AED\u00a0" + (Number.isNaN(f) ? "?" : (f / 100).toLocaleString("en-US", { minimumFractionDigits: 2 }));

export default function BankTest() {
  const [slug, setSlug] = useState(CAMPAIGNS[0][0]);
  const [purpose, setPurpose] = useState("zakat");
  const [amount, setAmount] = useState("1000");
  const [t, setT] = useState<Transfer | null>(null);
  const [res, setRes] = useState<{ matched: { line: Line }[]; review: { line: Line; reason: string }[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const post = async (body: object) => {
    setBusy(true); setErr(null);
    const j = await fetch("/api/payments/iban", { method: "POST", body: JSON.stringify(body) }).then((r) => r.json()).catch(() => ({ error: "The server could not be reached." }));
    setBusy(false);
    if (j.error) { setErr(j.error); return null; }
    return j;
  };
  return (
    <div className="grid" style={{ gap: 16, maxWidth: 760, margin: "24px auto" }}>
      <div className="row between wrap"><h1 style={{ fontSize: 26 }}>Bank transfer (test)</h1><span className="chip warn">Test only</span></div>
      <div className="card pad note" style={{ borderColor: "var(--warn)" }}><b>Do not send money to this IBAN.</b> It is made up for this test. {TEST_BANK_NOTE} A transfer here is AED only: nothing goes to a campaign vault and nothing counts toward a zakat period.</div>

      <section className="card pad grid" style={{ gap: 10 }}>
        <label className="grid" style={{ gap: 4 }}>Campaign
          <select value={slug} onChange={(e) => setSlug(e.target.value)}>{CAMPAIGNS.map(([s, n]) => <option key={s} value={s}>{n}</option>)}</select>
        </label>
        <div className="row" style={{ gap: 8 }}>
          {["zakat", "sadaqah"].map((p) => <button key={p} className={"btn sm " + (purpose === p ? "" : "ghost")} onClick={() => setPurpose(p)}>{p === "zakat" ? "Zakat" : "Sadaqah"}</button>)}
        </div>
        <label className="grid" style={{ gap: 4 }}>Amount (AED)<input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
        <button className="btn" style={{ justifySelf: "start" }} disabled={busy} onClick={async () => { const j = await post({ action: "expect", slug, purpose, amount }); if (j) { setT(j.transfer); setRes(null); } }}>Get a transfer reference</button>
      </section>

      {t && (
        <section className="card pad grid" style={{ gap: 8 }}>
          <h2 style={{ fontSize: 19 }}>Transfer details (test)</h2>
          <table className="note" style={{ width: "100%" }}><tbody>
            <tr><td>IBAN (sample, not a real account)</td><td className="mono" style={{ textAlign: "right" }}>{TEST_IBAN}</td></tr>
            <tr><td>Reference (write it in the transfer text)</td><td className="mono" style={{ textAlign: "right" }}><b>{t.ref}</b></td></tr>
            <tr><td>Amount</td><td style={{ textAlign: "right" }}>{aed(t.amountFils)}</td></tr>
            <tr><td>For</td><td style={{ textAlign: "right" }}>{t.purpose === "zakat" ? "Zakat" : "Sadaqah"}, {t.title} ({t.recipient}, sample)</td></tr>
            <tr><td>State</td><td style={{ textAlign: "right" }}>{t.matched ? `matched to statement line ${t.matched}` : "waiting for the bank statement"}</td></tr>
          </tbody></table>
          <div className="note">The reference ends in two check digits, so a typo is caught instead of matching the wrong gift.</div>
          <button className="btn ghost" style={{ justifySelf: "start" }} disabled={busy} onClick={async () => { const j = await post({ action: "simulate", ref: t.ref }); if (j) { setRes(j); if (j.transfer) setT(j.transfer); } }}>Simulate the bank statement</button>
        </section>
      )}

      {res && (
        <section className="card pad grid" style={{ gap: 10 }}>
          <h2 style={{ fontSize: 19 }}>Synthetic statement</h2>
          <div className="note">Five lines: a wrong amount, the exact transfer, a typo in the reference, no reference, and the exact line again.</div>
          <b>Matched ({res.matched.length})</b>
          {res.matched.length ? <ul className="note" style={{ margin: 0, paddingLeft: 18 }}>{res.matched.map((m) => <li key={m.line.id}>{m.line.id} · {aed(m.line.amountFils)} · “{m.line.text}”</li>)}</ul> : <div className="note">None: this transfer was already matched.</div>}
          <b>Review queue ({res.review.length})</b>
          <ul className="note" style={{ margin: 0, paddingLeft: 18 }}>{res.review.map((r, i) => <li key={i}>{r.line.id} · {aed(r.line.amountFils)} · “{r.line.text}” → <b>{r.reason}</b></li>)}</ul>
          <div className="note">A person checks each line in the queue; nothing there is counted as a gift.</div>
        </section>
      )}
      {err && <div className="note" style={{ color: "var(--warn)" }}>{err}</div>}
      <Link className="btn ghost" href="/pay-card" style={{ justifySelf: "start" }}>Back to card payment</Link>
    </div>
  );
}
