"use client";
// R03: the settlement simulation of one guest payment, and the separate events with their sources.
// Only the browser that owns the payment sees the link to the vault gift.
import { explorer } from "@/lib/chain";
import { filsText } from "@/lib/payments/model";
import type { SynthQuote, TimelineEvent } from "@/lib/settlement/model";

export type SimView = {
  label: string; state?: string; blocked?: string | null; review?: string | null; quote?: SynthQuote | null; sig?: string | null; donation?: string | null;
  partner?: string | null; program?: string | null; attempts?: { sig: string; outcome: string | null; at: number }[]; events?: { at: number; note: string }[]; bank?: { kind: string; fils: number; at: number }[];
};

const STATE: Record<string, string> = {
  planned: "Planned: waiting for the partner's transaction", signed: "Signed by the partner, being sent", submitted: "Sent to Solana, waiting for it to land",
  confirmed: "Landed on Solana, being checked", verified: "In the campaign vault, checked on chain", needs_review: "Needs review",
};
const EV: Record<string, string> = { done: "done", pending: "waiting", unknown: "not known", failed: "failed", expired: "stopped", refunded: "refunded at the bank", disputed: "disputed (chargeback)" };
const when = (s: number) => new Date(s * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const tokens = (units: string) => "$" + (Number(units) / 1e6).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 6 }) + " test tokens";

export default function SettlementPanel({ sim, timeline, busy, requote }: { sim: SimView | null; timeline: TimelineEvent[]; busy: boolean; requote: () => void }) {
  const q = sim?.quote;
  return (
    <section className="card pad grid" style={{ gap: 10, marginTop: 16 }}>
      {sim && (
        <>
          <div className="row between wrap" style={{ gap: 8 }}><h2 style={{ fontSize: 19 }}>Settlement simulation</h2><span className="chip warn">Simulation</span></div>
          <div className="note">A rehearsal of what a licensed partner would do: take the dirhams, convert them and fund the campaign vault. Here a separate test key, “{sim.label}”, runs the real donate instruction once with <b>test tokens</b> on a test program. No real money is converted, and the partner is never shown as you.</div>
          {sim.state && <div className={`verdict ${sim.state === "verified" ? "fair" : "hold"}`} role="status"><b>{STATE[sim.state] ?? sim.state}</b>{sim.blocked ? ` · ${sim.blocked}` : ""}</div>}
          {sim.blocked && /quote/i.test(sim.blocked) && <button className="btn sm" style={{ justifySelf: "start" }} disabled={busy} onClick={requote}>Confirm a new synthetic quote</button>}
          {sim.review && <div className="note" style={{ color: "var(--warn)" }}>Kept for review: {sim.review}.</div>}
          {q && (
            <table className="note" style={{ width: "100%" }}>
              <tbody>
                <tr><td>You paid</td><td style={{ textAlign: "right" }}>{filsText(q.grossFils)}</td></tr>
                <tr><td>Provider cost (example), borne by {q.costBorneBy}</td><td style={{ textAlign: "right" }}>{filsText(q.providerCostFils)}</td></tr>
                <tr><td>Conversion cost (example)</td><td style={{ textAlign: "right" }}>{filsText(q.conversionCostFils)}</td></tr>
                <tr><td><b>To the campaign vault</b> (the full amount)</td><td style={{ textAlign: "right" }}><b>{tokens(q.units)}</b></td></tr>
                <tr><td colSpan={2}>Rate {q.rate} AED per test dollar · source: {q.source} · version {q.version} · rounded {q.rounding} · quoted {when(q.at)}, valid until {when(q.expiresAt)}</td></tr>
              </tbody>
            </table>
          )}
          {sim.sig && <div className="note">Vault gift: <a className="x" href={explorer("tx", sim.sig)} target="_blank" rel="noreferrer">transaction on Solana devnet</a>{sim.donation ? <> · donation record <span className="mono">{sim.donation.slice(0, 8)}…</span></> : null}. Only this browser sees this link.</div>}
          {!!sim.bank?.length && <div className="note">At the bank after this: {sim.bank.map((b) => `${b.kind.replace("_", " ")} ${filsText(b.fils)}`).join(", ")}. The gift on Solana is not reversed automatically.</div>}
          {!!sim.events?.length && (
            <details><summary className="x" style={{ cursor: "pointer" }}>Settlement steps</summary>
              <ul className="note" style={{ margin: "6px 0 0", paddingLeft: 18 }}>{sim.events.map((e, i) => <li key={i}>{when(e.at)} · {e.note}</li>)}</ul>
            </details>
          )}
        </>
      )}
      <h3 style={{ fontSize: 16, margin: sim ? "6px 0 0" : 0 }}>Each event, with its source</h3>
      <ol className="track">
        {timeline.map((t) => (
          <li key={t.key} className={t.state === "done" ? "ok" : ""}>
            <span className="track-dot">{t.state === "done" ? "✓" : "•"}</span>
            <div>
              <b>{t.title}</b> <span className="note">· {EV[t.state] ?? t.state}</span>
              {t.simulation && <> <span className="chip warn">Simulation</span></>}
              {t.level === "campaign-level evidence" && <> <span className="chip">Campaign-level evidence</span></>}
              <div className="note">{t.at ? when(t.at) + " · " : ""}source: {t.source} · responsible: {t.responsible}{t.evidence ? ` · ${t.evidence.length > 40 ? t.evidence.slice(0, 10) + "…" : t.evidence}` : ""}</div>
            </div>
          </li>
        ))}
      </ol>
      <div className="note">Invoice, supplier and delivery come from the campaign&apos;s own records on Solana. They show what the campaign did, not that this gift reached a given person.</div>
    </section>
  );
}
