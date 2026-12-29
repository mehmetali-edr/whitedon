"use client";
// Shown next to "Pay by card" while card payments go to Tap in test mode: what to type on Tap's page.
import { useState } from "react";
import { TAP_TEST_CARDS } from "@/lib/payments/tapModel";

export default function TapTestCard() {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (v: string) => navigator.clipboard.writeText(v.replace(/\s/g, "")).then(() => { setCopied(v); setTimeout(() => setCopied(null), 1500); }, () => setCopied(null));
  return (
    <div className="note grid" style={{ gap: 6, borderLeft: "3px solid var(--warn)", paddingLeft: 10 }}>
      <span><b>Test payment on Tap&apos;s test page. No real money.</b> Use a test card, never your own card. Any name works.</span>
      <table style={{ width: "100%", fontSize: 13 }}>
        <tbody>
          {TAP_TEST_CARDS.map((c) => (
            <tr key={c.number + c.expiry}>
              <td>{c.brand}</td>
              <td className="mono">{c.number} <button type="button" className="btn ghost sm" style={{ padding: "2px 8px" }} onClick={() => copy(c.number)} aria-label={`Copy ${c.brand} test card number`}>{copied === c.number ? "Copied" : "Copy"}</button></td>
              <td className="mono">{c.expiry}</td>
              <td className="mono">CVV {c.cvv}</td>
              <td>{c.note}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <span>These are Tap&apos;s published test cards. WhiteDon never sees what you type there.</span>
    </div>
  );
}
