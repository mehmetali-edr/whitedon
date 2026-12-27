"use client";
import { useMemo, useState, useSyncExternalStore } from "react";
import { CHAIN, explorer, short, usd } from "@/lib/chain";
import { useChain } from "@/lib/useChain";
import { AddrLink, StatusChip, ago, campaignName } from "@/components/Bits";
import { QUIET_NAME, hidden, useQuiet } from "@/lib/quiet";
import { useWallet } from "@solana/wallet-adapter-react";
import { SIGNER_ROLES } from "@/lib/catalog";
import { isPublicId, publicTotals } from "@/lib/publicTotals";

const readQuery = () => new URLSearchParams(window.location.search).get("q") ?? "";

export default function Ledger() {
  const { state } = useChain();
  const quiet = useQuiet();
  const viewer = useWallet().publicKey?.toBase58();
  const initialQ = useSyncExternalStore(() => () => {}, readQuery, () => "");
  const [q, setQ] = useState<string | null>(null);
  const query = (q ?? initialQ).trim().toLowerCase();
  const [tab, setTab] = useState<"all" | "in" | "out">("all");
  const [showTests, setShowTests] = useState(false);

  const rows = useMemo(() => {
    if (!state) return [];
    const ins = state.donations.map((d) => ({
      key: d.pda,
      kind: "in" as const,
      time: d.time,
      campaign: d.campaign,
      what: `Donation receipt #${d.index + 1}`,
      who: hidden(quiet, d, viewer) ? "" : d.donor,
      amount: hidden(quiet, d, viewer) ? NaN : d.amount,
      account: d.pda,
      inv: null,
    }));
    const outs = state.invoices.map((i) => ({
      key: i.pda,
      kind: "out" as const,
      time: i.time,
      campaign: i.campaign,
      what: i.description,
      who: i.payee,
      amount: i.amount,
      account: i.pda,
      inv: i,
    }));
    return [...ins, ...outs]
      .filter((r) => tab === "all" || r.kind === tab)
      // a search looks everywhere, so a receipt or an account can always be found
      .filter((r) => showTests || query || isPublicId(r.campaign))
      .filter((r) => !query || [r.what, r.who, r.account, campaignName(r.campaign)].join(" ").toLowerCase().includes(query))
      .sort((a, b) => b.time - a.time);
  }, [state, tab, query, showTests, quiet, viewer]);

  const t = useMemo(() => publicTotals(state), [state]);

  return (
    <>
      <div className="section-title page-hero">
        <div>
          <h1 style={{ fontSize: 30 }}>Every dollar in, every dollar out</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 640 }}>
            Read straight from the WhiteDon program on Solana devnet. Nothing here is typed in by hand: each row is an on-chain account you can open in the explorer. The totals and the list cover the six sample campaigns; test money only.
          </p>
        </div>
        <a className="btn ghost sm" href={explorer("address", CHAIN.programId)} target="_blank" rel="noreferrer">Program on explorer ↗</a>
      </div>

      <div className="cards" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}>
        <div className="card pad stat"><b>{state ? usd(t.raised) : "…"}</b><span>test dollars donated</span></div>
        <div className="card pad stat"><b>{state ? usd(t.spent) : "…"}</b><span>test dollars paid to test suppliers</span></div>
        <div className="card pad stat"><b>{state ? usd(t.vault) : "…"}</b><span>test dollars waiting in vaults</span></div>
        <div className="card pad stat"><b style={t.vetoedUsd > 0 ? { color: "var(--bad)" } : undefined}>{state ? usd(t.vetoedUsd) : "…"}</b><span>test dollars stopped by a veto</span></div>
      </div>

      <div className="row between wrap" style={{ margin: "26px 0 14px" }}>
        <div className="filter">
          {(["all", "in", "out"] as const).map((k) => (
            <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
              {k === "all" ? "Everything" : k === "in" ? "Donations" : "Invoices & payouts"}
            </button>
          ))}
        </div>
        <label className="row note" style={{ gap: 6 }}><input type="checkbox" checked={showTests} onChange={(e) => setShowTests(e.target.checked)} /> Also list the archive, demo replays and sandbox runs</label>
        <input className="input" style={{ maxWidth: 320 }} placeholder="Filter by wallet, campaign, item" value={q ?? initialQ} onChange={(e) => setQ(e.target.value)} />
      </div>

      <div className="card scroll-x">
        <table className="t ledger-t">
          <thead>
            <tr><th>When</th><th>Campaign</th><th>Entry</th><th>From / to</th><th style={{ textAlign: "right" }}>Amount</th><th>Status</th><th>Account</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <td className="note">{ago(r.time)}</td>
                <td>{campaignName(r.campaign)}</td>
                <td>{r.what}{r.inv?.vetoedBy && <div className="note">Vetoed by {state?.campaigns.find((c) => c.id === r.campaign)?.rules?.independent === r.inv.vetoedBy ? "the independent signer" : SIGNER_ROLES[(state?.campaigns.find((c) => c.id === r.campaign)?.signers ?? []).indexOf(r.inv.vetoedBy)] ?? short(r.inv.vetoedBy)}</div>}</td>
                <td>{r.who ? <AddrLink addr={r.who}>{short(r.who)}</AddrLink> : <span>{QUIET_NAME}</span>}<div className="note">{r.kind === "in" ? "donor" : "supplier"}</div></td>
                <td style={{ textAlign: "right", fontWeight: 700, color: r.kind === "in" ? "var(--ok)" : "var(--text)" }}>{Number.isNaN(r.amount) ? <span className="note">not shown</span> : <>{r.kind === "in" ? "+" : "−"}{usd(r.amount, 2)}</>}</td>
                <td>{r.inv ? <StatusChip inv={r.inv} /> : <span className="chip ok">Received</span>}</td>
                <td><AddrLink addr={r.account}>{short(r.account)}</AddrLink></td>
              </tr>
            ))}
          </tbody>
        </table>
        {!state && <div className="pad note">Reading the chain…</div>}
        {state && rows.length === 0 && <div className="pad note">No entries match.</div>}
      </div>
    </>
  );
}
