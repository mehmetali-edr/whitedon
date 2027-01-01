"use client";
// Card payment test: give in dirhams without a wallet. Test only, separate from Solana gifts.
import { useEffect, useState } from "react";
import TapTestCard from "@/components/TapTestCard";
import { useCardProvider } from "@/components/CardPayButton";
import { PREFILL_KEY, filsField, inLimits, readPrefill, type Prefill } from "@/lib/payments/prefill";
import { AANI_FEE_NOTE, MIN_FILS, MAX_FILS, methodName, methodProblem, type Method } from "@/lib/payments/model";
import { EXAMPLE_FEE_NOTE, exampleFee, joinAmounts, aedToFils, filsText, type Purpose, type Terms } from "@/lib/payments/model";

import { metaBySlug } from "@/lib/catalog";
import PayWays from "@/components/PayWays";
import Link from "next/link";
import { NOT_COLLECTOR } from "@/lib/zakatLabel";
import type { Mode, SynthQuote } from "@/lib/settlement/model";

export default function PayCard() {
  const [slug, setSlug] = useState("");
  const [campaigns, setCampaigns] = useState<string[] | null>(null);
  // R03: the accounting mode; AED only unless the person picks the simulation (and it can run here)
  const [mode, setMode] = useState<Mode>("aed_only");
  const [simInfo, setSimInfo] = useState<{ available: boolean; reason: string | null; partner: string; maxFils?: number } | null>(null);
  const allowed = campaigns?.includes(slug);
  const recipient = allowed ? metaBySlug(slug) : undefined;
  useEffect(() => {
    fetch("/api/payments/status", {cache:"no-store"}).then(r => r.json())
      .then(j => { setCampaigns(j.enabled ? j.campaigns : []); setSimInfo(j.settlementSim ?? null); }).catch(() => setCampaigns([]));
  }, []);
  const [purpose, setPurpose] = useState<Purpose | null>(null);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<Method>("card");
  const prov = useCardProvider();
  const [q, setQ] = useState<{ quoteId: string; terms: Terms; settleQuote?: SynthQuote } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [fallback, setFallback] = useState(false);
  const [sim, setSim] = useState(false);
  useEffect(() => { setSim(new URLSearchParams(location.search).get("sim") === "1"); }, []);
  const fils = aedToFils(amount);
  const [from, setFrom] = useState<Prefill | null>(null);
  // a larger amount than one vault payment may send stays in dirhams, and the page says so
  const tooBigForVault = !!fils && !!simInfo?.maxFils && fils > simInfo.maxFils;
  // a handover from the calculator, the zakat wallet or a campaign: read once, then removed
  useEffect(() => {
    const p = readPrefill(sessionStorage.getItem(PREFILL_KEY), Math.floor(Date.now() / 1000));
    sessionStorage.removeItem(PREFILL_KEY);
    if (!p) return;
    setPurpose(p.purpose);
    setSlug(p.slug ?? "");
    if (p.fils) setAmount(filsField(p.fils));
    setFrom(p);
  }, []);

  const review = async () => {
    setErr(null); setBusy(true);
    const j = await fetch("/api/payments/quote", { method: "POST", body: JSON.stringify({ slug, purpose, amount, method, mode }) }).then((r) => r.json()).catch(() => ({ error: "The server could not be reached." }));
    setBusy(false);
    if (j.error) return setErr(j.error);
    if (j.terms?.slug !== slug || j.terms.purpose !== purpose || j.terms.amountFils !== fils || j.terms.method !== method || (j.terms.mode ?? "aed_only") !== mode) return setErr("Payment details changed. Please review them again.");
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
          <h1 style={{ fontSize: 30 }}>Give by card or Aani</h1>
          <div className="note">Test payment · Solana devnet</div>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 700 }}>Give in dirhams to a sample campaign without a wallet. No real money moves.</p>
          <p className="note" style={{ maxWidth: 700 }}>{NOT_COLLECTOR}</p>
        </div>
      </div>
      <div className="card pad grid" style={{ gap: 14, maxWidth: 640 }}>
        <div className="note" style={{ borderLeft: "3px solid var(--warn)", paddingLeft: 10 }}>
          <b>Test payment.</b> {prov?.name === "tap" && !sim ? "Card payments go to Tap's test page, where you type a test card." : "The built-in test payment page asks for no card or bank details."} WhiteDon never sees a card number, a CVV or a bank login: a real provider takes them on its own page, and Aani is approved in your own bank app. Aani here is a built-in test request page, not connected to Aani or a bank. <b>Keep it in dirhams</b>: the payment is <b>not</b> a Solana donation and does not show in the campaign&apos;s vault. <b>Send it to the campaign vault on Solana</b>: once the payment is confirmed, the WhiteDon settlement partner (test) sends the amount at a test rate to the vault, with test tokens on Solana devnet; that gift is the partner&apos;s, shown as “Card payments (test)”, never as you. Neither is linked to a zakat period unless you count it toward your practice period. You get a test payment record, not the charity&apos;s official receipt.
        </div>
        {!q ? (
          <>
            <PayWays here="card" />
            <Link className="note" href="/pay-card/bank">Bank transfer (test)</Link>
            <div className="grid" style={{ gap: 6 }}>
              <label className="grid">Campaign
                <select className="input" value={allowed ? slug : ""} disabled={busy} onChange={e => setSlug(e.target.value)}>
                  <option value="">Choose a campaign</option>
                  {campaigns?.map(s => <option key={s} value={s}>{metaBySlug(s)?.title ?? s}</option>)}
                </select>
              </label>
              {campaigns && !campaigns.length && <p role="alert">Card payments unavailable. <a className="x" href="/zakat/pay">View wallet options</a></p>}
              {campaigns && campaigns.length > 0 && slug && !allowed && <p role="alert">This selection is unavailable. Choose another campaign.</p>}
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
              {from?.fils && from.usdCents && <span className="note">Original amount: ${(from.usdCents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} at the fixed peg of 3.6725 dirhams per dollar = {filsText(from.fils)}. You can change it.</span>}
              {amount && (!fils || !inLimits(fils)) && <span role="alert">Enter {filsText(MIN_FILS)} to {filsText(MAX_FILS)} with up to two decimals.</span>}
              {fils && inLimits(fils) && <span className="note">{filsText(fils)}. {method === "aani" ? `${AANI_FEE_NOTE}.` : `Fee ${filsText(exampleFee(fils))}: ${EXAMPLE_FEE_NOTE}.`}</span>}
            </label>
            <div className="grid" style={{ gap: 6 }}>
              <span>How do you want to pay?</span>
              <div className="row wrap" style={{ gap: 8 }}>
                {(["card", "aani"] as const).map((m) => {
                  const why = fils ? methodProblem(m, fils) : null;
                  return <button key={m} className={`btn sm ${method === m ? "" : "ghost"}`} aria-pressed={method === m} disabled={!!why} title={why ?? undefined} onClick={() => setMethod(m)}>{m === "card" ? "Card" : "Aani (instant bank payment)"}</button>;
                })}
              </div>
              <span className="note">{method === "card" ? `Debit or credit card, on the payment provider\u2019s own page. Here: ${prov?.note ?? "…"}.` : "A request to pay goes to your bank app; you approve it there. Here a built-in test request page stands in for it."}</span>
              {method === "card" && prov?.name === "tap" && !sim && <TapTestCard />}
              {method === "card" && sim && <span className="note">Built-in test card page chosen: no Tap, no card details.</span>}
              {fils && methodProblem("aani", fils) && <span className="note">{methodProblem("aani", fils)}</span>}
            </div>
            <div className="grid" style={{ gap: 6 }} role="radiogroup" aria-label="How this payment is accounted for">
              <span>How is this payment accounted for?</span>
              <label className="row" style={{ gap: 8, alignItems: "flex-start" }}><input type="radio" name="mode" checked={mode === "aed_only"} onChange={() => setMode("aed_only")} /><span><b>Keep it in dirhams</b> (default). No Solana vault changes.</span></label>
              <label className="row" style={{ gap: 8, alignItems: "flex-start", opacity: simInfo?.available && !tooBigForVault ? 1 : 0.6 }}><input type="radio" name="mode" disabled={!simInfo?.available || (tooBigForVault && mode !== "settlement_sim")} checked={mode === "settlement_sim"} onChange={() => setMode("settlement_sim")} /><span><b>Send it to the campaign vault on Solana</b> Test money on Solana devnet, not real money. After the payment is confirmed, {simInfo?.partner || "the WhiteDon settlement partner (test)"} sends the amount at a test rate to the campaign vault.{simInfo?.available && simInfo.maxFils ? <> Up to {filsText(simInfo.maxFils)} per payment.</> : null}{simInfo && !simInfo.available && simInfo.reason ? <> <br /><span className="note">Not available here: {simInfo.reason}</span></> : null}</span></label>
            </div>
            {mode === "settlement_sim" && tooBigForVault && <span role="alert">At most {filsText(simInfo!.maxFils!)} can go to the vault in one payment. Lower the amount or keep it in dirhams.</span>}
            {recipient && <div className="note">Recipient · {recipient.org} (sample) · {recipient.title}</div>}
            <button className="btn" disabled={!recipient || !purpose || !fils || !inLimits(fils) || busy || (mode === "settlement_sim" && tooBigForVault) || !!(fils && methodProblem(method, fils))} onClick={review}>{busy ? "Checking…" : "Review the payment"}</button>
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
                <tr><td>Accounted for as</td><td style={{ textAlign: "right" }}>{q.terms.mode === "settlement_sim" ? "Sent to the campaign vault on Solana" : "Kept in dirhams"}</td></tr>
                {q.settleQuote ? <>
                  <tr><td>Provider cost, borne by {q.settleQuote.costBorneBy}</td><td style={{ textAlign: "right" }}>{filsText(q.settleQuote.providerCostFils)}</td></tr>
                  <tr><td>Conversion cost (example)</td><td style={{ textAlign: "right" }}>{filsText(q.settleQuote.conversionCostFils)}</td></tr>
                  <tr><td><b>To the campaign vault</b> (the full amount, test tokens)</td><td style={{ textAlign: "right" }}><b>${(Number(q.settleQuote.units) / 1e6).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 6 })}</b></td></tr>
                  <tr><td colSpan={2}>Rate {q.settleQuote.rate} AED per test dollar · test rate · version {q.settleQuote.version} · rounded {q.settleQuote.rounding} · valid until {new Date(q.settleQuote.expiresAt * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</td></tr>
                </> : <tr><td>Would reach the charity</td><td style={{ textAlign: "right" }}>{filsText(q.terms.amountFils - q.terms.feeFils)}</td></tr>}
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
        {fallback && q && <button className="btn ghost" disabled={busy} onClick={() => pay(true)}>Use the built-in test card page instead (no Tap, no card details)</button>}
      </div>
    </>
  );
}
