"use client";
// Back from the payment page. This page proves nothing by itself: it asks the server, which reads the
// order from the provider, and then shows the payment's own page.
import { useEffect, useState } from "react";
import Link from "next/link";

export default function PayReturn() {
  const [msg, setMsg] = useState("Checking the payment with the provider…");
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    // Tap names only its charge (tap_id); our own pages name the payment (ref)
    const find = q.get("tap_id")
      ? fetch(`/api/payments/by-order?tap_id=${encodeURIComponent(q.get("tap_id") ?? "")}`, { cache: "no-store" }).then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error ?? "This payment could not be found."); return j.id as string; })
      : Promise.resolve(q.get("ref"));
    find
      .then(async (ref) => {
        if (!ref) return setMsg("No payment reference in this address.");
        const r = await fetch(`/api/payments/${encodeURIComponent(ref)}?from=return`, { cache: "no-store" });
        const j = await r.json();
        if (!r.ok) return setMsg(j.error ?? "This payment could not be found.");
        location.replace(`/pay-card/${encodeURIComponent(ref)}`);
      })
      .catch((e: unknown) => setMsg(e instanceof Error && e.message !== "Failed to fetch" ? e.message : "The server could not be reached. Open the payment again in a moment."));
  }, []);
  return (
    <div className="card pad grid" style={{ gap: 10, maxWidth: 520, margin: "40px auto" }}>
      <div className="row between"><b>Test payment</b><span className="chip warn">Test</span></div>
      <div className="note">{msg}</div>
      <Link className="x note" href="/pay-card">Start a test payment</Link>
    </div>
  );
}
