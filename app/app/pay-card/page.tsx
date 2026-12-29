"use client";
// Card payment test: give in dirhams without a wallet. Test only, separate from Solana gifts.
import { useEffect, useState } from "react";
import TapTestCard from "@/components/TapTestCard";
import { useCardProvider } from "@/components/CardPayButton";
import { PREFILL_KEY, filsField, inLimits, readPrefill, type Prefill } from "@/lib/payments/prefill";
import { AANI_FEE_NOTE, MAX_FILS, methodName, methodProblem, type Method } from "@/lib/payments/model";
import { EXAMPLE_FEE_NOTE, exampleFee, joinAmounts, aedToFils, filsText, type Purpose, type Terms } from "@/lib/payments/model";

const SLUG = "engineering-scholarships";

export default function PayCard() {
  const [purpose, setPurpose] = useState<Purpose | null>(null);
  const [amount, setAmount] = useState("1000");
  const [method, setMethod] = useState<Method>("card");
  const prov = useCardProvider();
  const [q, setQ] = useState<{ quoteId: string; terms: Terms } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [fallback, setFallback] = useState(false);
  const [sim, setSim] = useState(false);
  useEffect(() => { setSim(new URLSearchParams(location.search).get("sim") === "1"); }, []);
  const fils = aedToFils(amount);
  const [from, setFrom] = useState<Prefill | null>(null);
  // a handover from the calculator, the zakat wallet or a campaign: read once, then removed
  useEffect(() => {
    const p = readPrefill(sessionStorage.getItem(PREFILL_KEY), Math.floor(Date.now() / 1000));
    sessionStorage.removeItem(PREFILL_KEY);
    if (!p) return;
    setPurpose(p.purpose);
    if (p.fils) setAmount(filsField(p.fils));
    setFrom(p);
  }, []);

  const review = async () => {
    setErr(null); setBusy(true);
    const j = await fetch("/api/payments/quote", { method: "POST", body: JSON.stringify({ slug: SLUG, purpose, amount, method }) }).then((r) => r.json()).catch(() => ({ error: "The server could not be reached." }));
    setBusy(false);
    if (j.error) return setErr(j.error);
    setQ(j);
  };
  const pay = async (useSimulated = sim) => {
    if (!q) return;
    setErr(null); setBusy(true); setFallback(false);
    const j = await fetch("/api/payments/create", { method: "POST", body: JSON.stringify({ quoteId: q.quoteId, useSimulated }) }).then((r) => r.json()).catch(() => ({ error: "The server could not be reached." }));
    // Tap is down: the same order may go to the simulated card, but only if the person picks it
    if (j.fallback === "simulated") { setBusy(false); setFallback(true); return setErr(j.error); }
    if (j.error) { setBusy(false); setQ(null); return setErr(j.error); }
    location.href = j.payUrl;
  };

  return (
    <>
      <div className="section-title page-hero">
        <div>
          <h1 style={{ fontSize: 30 }}>Give by card or Aani <span className="chip warn" style={{ verticalAlign: "middle" }}>Test</span></h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 700 }}>A test of giving in dirhams without a wallet, to one sample scholarship campaign. No real money moves.</p>
        </div>
      </div>
      <div className="card pad grid" style={{ gap: 14, maxWidth: 640 }}>
        <div className="note" style={{ borderLeft: "3px solid var(--warn)", paddingLeft: 10 }}>
          <b>Test payment.</b> {prov?.name === "tap" && !sim ? "Card payments go to Tap's test page, where you type a test card." : "The payment page is a simulation and asks for no card or bank details."} WhiteDon never sees a card number, a CVV or a bank login: a real provider takes them on its own page, and Aani is approved in your own bank app. The Aani option here is simulated and not connected to Aani. A payment here is <b>not</b> a Solana donation: it does not show in the campaign&apos;s vault or totals on Solana, and it is not linked to a zakat period in your zakat wallet. You get a test payment record, not the charity&apos;s official receipt.
        </div>
        {!q ? (
          <>
            <div className="grid" style={{ gap: 6 }}>
              <span>Is this zakat or sadaqah?</span>
              <div className="row wrap" style={{ gap: 8 }}>
                {(["zakat", "sadaqah"] as const).map((p) => (
                  <button key={p} className={`btn sm ${purpose === p ? "" : "ghost"}`} aria-pressed={purpose === p} onClick={() => setPurpose(p)}>{p === "zakat" ? "Zakat" : "Sadaqah"}</button>
                ))}
              </div>
            </div>
            <label className="grid" style={{ gap: 6 }}>
              <span>Amount (AED, UAE dirhams)</span>
              <input className="input" style={{ maxWidth: 200 }} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
              {from?.fils && from.usdCents && <span className="note">From the {from.from === "calculator" ? "calculator" : from.from === "wallet" ? "zakat wallet" : "campaign page"}: ${(from.usdCents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} at the fixed peg of 3.6725 dirhams per dollar = {filsText(from.fils)}. You can change it.{!inLimits(from.fils) && ` This test takes at most ${filsText(MAX_FILS)} per payment.`}</span>}
              {fils && <span className="note">{filsText(fils)}. {method === "aani" ? `${AANI_FEE_NOTE}.` : `Fee ${filsText(exampleFee(fils))}: ${EXAMPLE_FEE_NOTE}.`}</span>}
            </label>
            <div className="grid" style={{ gap: 6 }}>
              <span>How do you want to pay? <span className="chip warn">Test</span></span>
              <div className="row wrap" style={{ gap: 8 }}>
                {(["card", "aani"] as const).map((m) => {
                  const why = fils ? methodProblem(m, fils) : null;
                  return <button key={m} className={`btn sm ${method === m ? "" : "ghost"}`} aria-pressed={method === m} disabled={!!why} title={why ?? undefined} onClick={() => setMethod(m)}>{m === "card" ? "Card" : "Aani (instant bank payment)"}</button>;
                })}
              </div>
              <span className="note">{method === "card" ? `Debit or credit card, on the payment provider\u2019s own page. Here: ${prov?.note ?? "…"}.` : "A request to pay goes to your bank app; you approve it there. Simulated here."}</span>
              {method === "card" && prov?.name === "tap" && !sim && <TapTestCard />}
              {method === "card" && sim && <span className="note">Simulated card chosen: a made-up page, no Tap, no card details.</span>}
              {fils && methodProblem("aani", fils) && <span className="note">{methodProblem("aani", fils)}</span>}
            </div>
            <div className="note">Recipient: Tolvarin Builders Fund (sample organization), for “Scholarships for 40 engineering students”.</div>
            <button className="btn" disabled={!purpose || !fils || busy || !!(fils && methodProblem(method, fils))} onClick={review}>{busy ? "Checking…" : "Review the payment"}</button>
          </>
        ) : (
          <>
            <h2 style={{ fontSize: 19 }}>Check and confirm</h2>
            <table className="note" style={{ width: "100%" }}>
              <tbody>
                <tr><td>Recipient</td><td style={{ textAlign: "right" }}>{q.terms.recipient} (sample)</td></tr>
                <tr><td>For</td><td style={{ textAlign: "right" }}>{q.terms.title}</td></tr>
                <tr><td>Given as</td><td style={{ textAlign: "right" }}>{q.terms.purpose === "zakat" ? "Zakat" : "Sadaqah"}</td></tr>
                <tr><td>Paid with</td><td style={{ textAlign: "right" }}>{methodName(q.terms.method ?? "card")} (test)</td></tr>
                <tr><td>Amount</td><td style={{ textAlign: "right" }}><b>{filsText(q.terms.amountFils)}</b></td></tr>
                <tr><td>Possible fee: {joinAmounts(q.terms.feeNote)}</td><td style={{ textAlign: "right" }}>{q.terms.method === "aani" ? "not known yet" : filsText(q.terms.feeFils)}</td></tr>
                <tr><td>Would reach the charity</td><td style={{ textAlign: "right" }}>{filsText(q.terms.amountFils - q.terms.feeFils)}</td></tr>
              </tbody>
            </table>
            <div className="note">These terms are fixed on the server. To change the amount or the purpose, go back and review again.</div>
            <div className="row wrap" style={{ gap: 8 }}>
              <button className="btn" disabled={busy} onClick={() => pay()}>{busy ? "Opening the payment page…" : q.terms.method === "aani" ? `Confirm and send the Aani request for ${filsText(q.terms.amountFils)}` : `Confirm and pay ${filsText(q.terms.amountFils)}`}</button>
              <button className="btn ghost" disabled={busy} onClick={() => setQ(null)}>Change</button>
            </div>
          </>
        )}
        {err && <div className="note" style={{ color: "var(--warn)" }}>{err}</div>}
        {fallback && q && <button className="btn ghost" disabled={busy} onClick={() => pay(true)}>Use the simulated card instead (made-up page, no Tap, no card details)</button>}
      </div>
    </>
  );
}
