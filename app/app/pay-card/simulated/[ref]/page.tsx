"use client";
// The simulated provider's payment page, used while no payment provider is connected.
import { use, useState } from "react";

export default function SimulatedProvider({ params }: { params: Promise<{ ref: string }> }) {
  const { ref } = use(params);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const go = async (outcome: "pay" | "decline" | "cancel") => {
    setBusy(true);
    const j = await fetch("/api/payments/simulated", { method: "POST", body: JSON.stringify({ ref, outcome }) }).then((r) => r.json()).catch(() => ({ error: "The server could not be reached." }));
    if (j.error) { setBusy(false); return setErr(j.error); }
    location.href = j.next;
  };
  return (
    <div className="card pad grid" style={{ gap: 14, maxWidth: 520, margin: "40px auto" }}>
      <div className="row between"><b>Simulated payment page</b><span className="chip warn">Test</span></div>
      <div className="note">This page stands in for the payment provider&apos;s page while none is connected. It is a simulation: it asks for no card details and no money moves. With a real provider, its own page takes the card, and WhiteDon never sees the card number or CVV.</div>
      <div className="note mono">Order {ref}</div>
      <div className="row wrap" style={{ gap: 8 }}>
        <button className="btn" disabled={busy} onClick={() => go("pay")}>Simulate a successful payment</button>
        <button className="btn ghost" disabled={busy} onClick={() => go("decline")}>Simulate a declined card</button>
        <button className="btn ghost" disabled={busy} onClick={() => go("cancel")}>Cancel</button>
      </div>
      {err && <div className="note" style={{ color: "var(--warn)" }}>{err}</div>}
    </div>
  );
}
