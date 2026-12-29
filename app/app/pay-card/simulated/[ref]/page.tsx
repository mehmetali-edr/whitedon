"use client";
// The simulated provider's page, used while no payment provider is connected: a card page, or an
// Aani "request sent to your bank app" waiting screen. Neither asks for card, bank or identity details.
import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AANI_EXPIRY_SECS, AANI_WAIT_SECS, filsText, type SimOutcome } from "@/lib/payments/model";

type Sim = { method: "card" | "aani"; state: string; amountFils: number; expiresAt: number | null; now: number; returnUrl: string };
// clearly fake and not editable: this test never asks for a real phone number
const FAKE_MOBILE = "+971 50 555 0100 (made up)";

export default function SimulatedProvider({ params }: { params: Promise<{ ref: string }> }) {
  const { ref } = use(params);
  const [sim, setSim] = useState<Sim | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [skew, setSkew] = useState(0);
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));

  const load = useCallback(() => fetch(`/api/payments/simulated?ref=${encodeURIComponent(ref)}`, { cache: "no-store" }).then(async (r) => {
    const j = await r.json();
    if (!r.ok) return setErr(j.error);
    setSim(j);
    setSkew(j.now - Math.floor(Date.now() / 1000));
  }).catch(() => setErr("The server could not be reached.")), [ref]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000); return () => clearInterval(t); }, []);

  const go = async (outcome: SimOutcome) => {
    setBusy(true);
    const j = await fetch("/api/payments/simulated", { method: "POST", body: JSON.stringify({ ref, outcome }) }).then((r) => r.json()).catch(() => ({ error: "The server could not be reached." }));
    if (j.error) { setBusy(false); setErr(j.error); return load(); }
    location.href = j.next;
  };

  if (!sim) return (
    <div className="card pad grid" style={{ gap: 10, maxWidth: 520, margin: "40px auto" }}>
      <div className="note">{err ?? "Opening the test payment…"}</div>
      {err && <Link className="btn" style={{ justifySelf: "start" }} href="/pay-card">Start a test payment</Link>}
    </div>
  );

  if (sim.method === "card") return (
    <div className="card pad grid" style={{ gap: 14, maxWidth: 520, margin: "40px auto" }}>
      <div className="row between"><b>Simulated card payment page</b><span className="chip warn">Test</span></div>
      <div className="note">This page stands in for the payment provider&apos;s page while none is connected. It is a simulation: it asks for no card details and no money moves. With a real provider, its own page takes the card, and WhiteDon never sees the card number or CVV.</div>
      <div className="note mono">Order {ref} · {filsText(sim.amountFils)}</div>
      {sim.state === "STARTED" ? (
        <div className="row wrap" style={{ gap: 8 }}>
          <button className="btn" disabled={busy} onClick={() => go("pay")}>Simulate a successful payment</button>
          <button className="btn ghost" disabled={busy} onClick={() => go("decline")}>Simulate a declined card</button>
          <button className="btn ghost" disabled={busy} onClick={() => go("cancel")}>Cancel</button>
        </div>
      ) : <Link className="btn" style={{ justifySelf: "start" }} href={sim.returnUrl}>This order is already answered: see it</Link>}
      {err && <div className="note" style={{ color: "var(--warn)" }}>{err}</div>}
    </div>
  );

  // Aani: the request waits for an answer from the person's bank app
  const t = now + skew;
  const expires = sim.expiresAt ?? t;
  const left = Math.max(0, expires - (AANI_EXPIRY_SECS - AANI_WAIT_SECS) - t);
  const expired = sim.state === "EXPIRED" || (sim.state === "STARTED" && t >= expires);
  const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  return (
    <div className="card pad grid" style={{ gap: 14, maxWidth: 560, margin: "40px auto" }}>
      <div className="row between"><b>Aani request (simulated)</b><span className="chip warn">Test</span></div>
      <div className="note">A simulation of Aani, the UAE&apos;s instant bank payment. It is <b>not connected to Aani</b> or to any bank. With the real service, you approve the request in your own bank&apos;s app; WhiteDon never sees your bank login. No money moves here.</div>
      <table className="note" style={{ width: "100%" }}>
        <tbody>
          <tr><td>Amount</td><td style={{ textAlign: "right" }}><b>{filsText(sim.amountFils)}</b></td></tr>
          <tr><td>Sent to</td><td style={{ textAlign: "right" }} className="mono">{FAKE_MOBILE}</td></tr>
          <tr><td>Order</td><td style={{ textAlign: "right" }} className="mono">{ref}</td></tr>
        </tbody>
      </table>
      {expired ? (
        <>
          <div className="verdict hold">No answer came in time, so this request has expired. Nothing was taken. Start a new payment if you still want to give.</div>
          <div className="row wrap" style={{ gap: 8 }}>
            <Link className="btn" href={sim.returnUrl}>See this payment</Link>
            <button className="btn ghost" disabled={busy} onClick={() => go("approve")}>Simulate an approval after it expired</button>
          </div>
        </>
      ) : sim.state !== "STARTED" ? (
        <Link className="btn" style={{ justifySelf: "start" }} href={sim.returnUrl}>This request is already answered: see it</Link>
      ) : (
        <>
          <div className="verdict fair" role="status">
            {left > 0
              ? <>Request sent to your bank app. Waiting for your approval… <b className="mono">{mmss(left)}</b></>
              : <>No answer yet. The request stays open until {new Date(expires * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}: an approval before then still counts, once.</>}
          </div>
          <div className="note">You can close this tab: the payment page picks up the same request, and no second charge is made.</div>
          <div className="row wrap" style={{ gap: 8 }}>
            <button className="btn" disabled={busy} onClick={() => go("approve")}>{left > 0 ? "Simulate: approved in the bank app" : "Simulate a late approval"}</button>
            <button className="btn ghost" disabled={busy} onClick={() => go("decline")}>Simulate: declined in the bank app</button>
            <button className="btn ghost" disabled={busy} onClick={() => go("expire")}>Simulate: no answer (expire it)</button>
          </div>
        </>
      )}
      {err && <div className="note" style={{ color: "var(--warn)" }}>{err}</div>}
    </div>
  );
}
