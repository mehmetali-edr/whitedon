"use client";
import { useMemo, useState, useSyncExternalStore } from "react";
import { CHAIN, explorer, short, usd } from "@/lib/chain";
import { useChain } from "@/lib/useChain";
import { AddrLink, StatusChip, ago, campaignName } from "@/components/Bits";
import { SIGNER_ROLES } from "@/lib/catalog";

const readQuery = () => new URLSearchParams(window.location.search).get("q") ?? "";

export default function Ledger() {
  const { state } = useChain();
  const initialQ = useSyncExternalStore(() => () => {}, readQuery, () => "");
  const [q, setQ] = useState<string | null>(null);
  const query = (q ?? initialQ).trim().toLowerCase();
  const [tab, setTab] = useState<"all" | "in" | "out">("all");

  const rows = useMemo(() => {
    if (!state) return [];
    const ins = state.donations.map((d) => ({
      key: d.pda,
      kind: "in" as const,
      time: d.time,
      campaign: d.campaign,
      what: `Donation receipt #${d.index + 1}`,
      who: d.donor,
      amount: d.amount,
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
      .filter((r) => !query || [r.what, r.who, r.account, campaignName(r.campaign)].join(" ").toLowerCase().includes(query))
      .sort((a, b) => b.time - a.time);
  }, [state, tab, query]);

  const t = useMemo(() => {
    const cs = state?.campaigns ?? [];
    const raised = cs.reduce((a, c) => a + c.raised, 0);
    const spent = cs.reduce((a, c) => a + c.spent, 0);
    const vetoed = state?.invoices.filter((i) => i.status === "vetoed").reduce((a, i) => a + i.amount, 0) ?? 0;
    return { raised, spent, vault: raised - spent, vetoed };
  }, [state]);

  return (
    <>
      <div className="section-title" style={{ marginTop: 12 }}>
        <div>
          <span className="eyebrow">Open ledger</span>
          <h1 style={{ fontSize: 30 }}>Every dollar in, every dollar out</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 640 }}>
            Read straight from the WhiteDon program on Solana devnet. Nothing here is typed in by hand: each row is an on-chain account you can open in the explorer.
          </p>
        </div>
        <a className="btn ghost sm" href={explorer("address", CHAIN.programId)} target="_blank" rel="noreferrer">Program on explorer ↗</a>
      </div>

      <div className="cards" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}>
        <div className="card pad stat"><b>{usd(t.raised)}</b><span>donated</span></div>
        <div className="card pad stat"><b>{usd(t.spent)}</b><span>paid to suppliers</span></div>
        <div className="card pad stat"><b>{usd(t.vault)}</b><span>waiting in vaults</span></div>
        <div className="card pad stat"><b style={{ color: "var(--bad)" }}>{usd(t.vetoed)}</b><span>requested by invoices that were vetoed</span></div>
      </div>

      <div className="row between wrap" style={{ margin: "26px 0 14px" }}>
        <div className="filter">
          {(["all", "in", "out"] as const).map((k) => (
            <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
              {k === "all" ? "Everything" : k === "in" ? "Donations" : "Invoices & payouts"}
            </button>
          ))}
        </div>
        <input className="input" style={{ maxWidth: 320 }} placeholder="Filter by wallet, campaign, item" value={q ?? initialQ} onChange={(e) => setQ(e.target.value)} />
      </div>

      <div className="card scroll-x">
        <table className="t">
          <thead>
            <tr><th>When</th><th>Campaign</th><th>Entry</th><th>From / to</th><th style={{ textAlign: "right" }}>Amount</th><th>Status</th><th>Account</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <td className="note">{ago(r.time)}</td>
                <td>{campaignName(r.campaign)}</td>
                <td>{r.what}{r.inv?.vetoedBy && <div className="note">Vetoed by {SIGNER_ROLES[(state?.campaigns.find((c) => c.id === r.campaign)?.signers ?? []).indexOf(r.inv.vetoedBy)] ?? short(r.inv.vetoedBy)}</div>}</td>
                <td><AddrLink addr={r.who}>{short(r.who)}</AddrLink><div className="note">{r.kind === "in" ? "donor" : "supplier"}</div></td>
                <td style={{ textAlign: "right", fontWeight: 700, color: r.kind === "in" ? "var(--ok)" : "var(--text)" }}>{r.kind === "in" ? "+" : "−"}{usd(r.amount, 2)}</td>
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
