"use client";
// Back from the payment page. This page proves nothing by itself: it asks the server, which reads the
// order from the provider, and then shows the payment's own page.
import { useEffect, useState } from "react";
import Link from "next/link";

export default function PayReturn() {
  const [msg, setMsg] = useState("Checking the payment with the provider…");
  useEffect(() => {
    const ref = new URLSearchParams(location.search).get("ref");
    if (!ref) return setMsg("No payment reference in this address.");
    fetch(`/api/payments/${encodeURIComponent(ref)}?from=return`, { cache: "no-store" })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) return setMsg(j.error ?? "This payment could not be found.");
        location.replace(`/pay-card/${encodeURIComponent(ref)}`);
      })
      .catch(() => setMsg("The server could not be reached. Open the payment again in a moment."));
  }, []);
  return (
    <div className="card pad grid" style={{ gap: 10, maxWidth: 520, margin: "40px auto" }}>
      <div className="row between"><b>Test payment</b><span className="chip warn">Test</span></div>
      <div className="note">{msg}</div>
      <Link className="x note" href="/pay-card">Start a test payment</Link>
    </div>
  );
}
