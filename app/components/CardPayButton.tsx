"use client";
// "Pay by card · No wallet needed": shown only where card payments (test) are open. It hands the
// purpose and, when there is one, the amount to /pay-card through sessionStorage, never the URL.
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PREFILL_KEY, cardButtonVisible, makePrefill, type CardStatus, type Prefill } from "@/lib/payments/prefill";
import type { Purpose } from "@/lib/payments/model";

type Status = CardStatus & { provider?: "ngenius" | "simulated" | "tap" | null; providerNote?: string | null };
let cached: Promise<Status | null> | null = null;
const status = () => (cached ??= fetch("/api/payments/status", { cache: "no-store" })
  .then((r) => (r.ok ? (r.json() as Promise<Status>) : null))
  .catch((e: unknown) => { if (e instanceof TypeError) return null; throw e; }));

export function useCardPayments(slug?: string) {
  const [on, setOn] = useState(false);
  useEffect(() => { let live = true; status().then((s) => live && setOn(cardButtonVisible(s, slug))); return () => { live = false; }; }, [slug]);
  return on;
}

/** Which card provider this deployment uses (null until known). */
export function useCardProvider() {
  const [p, setP] = useState<{ name: string; note: string } | null>(null);
  useEffect(() => { let live = true; status().then((s) => live && s?.provider && setP({ name: s.provider, note: s.providerNote ?? s.provider })); return () => { live = false; }; }, []);
  return p;
}

export default function CardPayButton({ purpose, from, usdCents, slug, label = "Pay by card or Aani", variant = "ghost", note = "No wallet needed · test, no real money", buttonClass }: {
  purpose: Purpose; from: Prefill["from"]; usdCents?: number | null; slug?: string; label?: string; variant?: "primary" | "ghost" | "outline"; note?: string;
  /** A page's own button or link class (the giving design); the button then takes no look of its own. */
  buttonClass?: string;
}) {
  const on = useCardPayments(slug);
  const router = useRouter();
  if (!on) return null;
  const go = () => {
    sessionStorage.setItem(PREFILL_KEY, JSON.stringify(makePrefill(purpose, from, usdCents ?? null, Math.floor(Date.now() / 1000), slug)));
    router.push("/pay-card");
  };
  return (
    <span className="grid" style={{ gap: 4, justifyItems: "start" }}>
      <button type="button" className={buttonClass ?? (variant === "primary" ? "btn" : `btn ${variant}`)} style={buttonClass ? { border: 0, background: buttonClass.includes("primary") || buttonClass.includes("action") ? undefined : "none", font: "inherit", fontWeight: 700, color: "inherit", cursor: "pointer", padding: buttonClass.includes("primary") || buttonClass.includes("action") ? undefined : 0 } : undefined} onClick={go}>
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 10h18M7 15h3" /></svg>
        {label}
      </button>
      {note && <span className="note" style={{ fontSize: 12, ...(variant === "outline" ? { color: "inherit", opacity: 0.85 } : {}) }}>{note}</span>}
    </span>
  );
}
