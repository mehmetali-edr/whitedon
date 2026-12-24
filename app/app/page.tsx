"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { CAMPAIGNS, CATEGORIES, CINE_PHOTO } from "@/lib/catalog";
import { usd, short } from "@/lib/chain";
import { useChain } from "@/lib/useChain";
import { CampaignCard, ago, campaignName } from "@/components/Bits";
import WalletCard from "@/components/WalletCard";
import { ActivityFeed, CountUp, LiveTicker, money } from "@/components/Motion";
import DisasterAlerts, { useDisasters } from "@/components/DisasterAlerts";
import { useWallet } from "@solana/wallet-adapter-react";
import { CatGlyph } from "@/components/Glyph";
import ReceiptPath from "@/components/ReceiptPath";

/** Role-sandbox campaigns (ids from 1e9) are test runs: they stay off the public home page. */
const isPublic = (id: number) => id < 1_000_000_000;

export default function Home() {
  const { state, error } = useChain();
  const { publicKey } = useWallet();
  const [cat, setCat] = useState<number | null>(null);
  const byId = useMemo(() => new Map(state?.campaigns.map((c) => [c.id, c]) ?? []), [state]);

  const totals = useMemo(() => {
    const cs = state?.campaigns ?? [];
    return {
      raised: cs.reduce((a, c) => a + c.raised, 0),
      spent: cs.reduce((a, c) => a + c.spent, 0),
      donors: new Set(state?.donations.map((d) => d.donor)).size,
      held: state?.invoices.filter((i) => i.aiHeld).length ?? 0,
    };
  }, [state]);

  const feed = useDisasters();
  // A live disaster near a campaign pins that campaign first.
  const hit = feed?.matches[0] ? CAMPAIGNS.find((m) => m.id === feed.matches[0].campaign) : undefined;
  const urgent = hit ?? [...CAMPAIGNS].reverse().find((m) => m.urgent)!;
  const urgentView = byId.get(urgent.id);
  const pinned = new Set(feed?.matches.map((x) => x.campaign) ?? []);
  const list = CAMPAIGNS.filter((m) => cat === null || m.category === cat).sort((a, b) => Number(pinned.has(b.id)) - Number(pinned.has(a.id)) || Number(b.urgent) - Number(a.urgent));
  const lead = hit ?? CAMPAIGNS.find((m) => m.id === 1) ?? urgent;
  const featured = [lead, ...CAMPAIGNS.filter((m) => m.id !== lead.id).sort((a, b) => Number(b.urgent) - Number(a.urgent) || b.id - a.id).slice(0, 2)];
  const lastAudit = state?.invoices.filter((i) => i.note && isPublic(i.campaign)).sort((a, b) => (b.note!.at - a.note!.at))[0];

  return (
    <div className="home-wrap">
      <div className="home-main">
      <section className="cine">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={CINE_PHOTO} alt="" className="cine-bg kenburns" />
        <Link href="/review" className="cine-auditor">
          <span className="cine-shield" aria-hidden>
            <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6L12 3Z" /><path d="m9 12 2 2 4-4" /></svg>
          </span>
          <span>
            <b>AI Auditor active <span className="pulse" /></b>
            <span className="cine-sub">{lastAudit?.note ? `Last check: risk ${lastAudit.note.score}/100 · ${lastAudit.status === "vetoed" ? "stopped by veto" : lastAudit.status === "paid" ? "paid" : lastAudit.note.hold ? "held" : "fair"}` : "Every invoice is checked before money moves"}</span>
          </span>
          <svg className="cine-spark" viewBox="0 0 60 22" aria-hidden><polyline points="0,16 8,14 14,17 20,9 26,13 32,6 38,12 44,4 50,10 60,8" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
        </Link>
        <div className="cine-copy">
          <h1>Trust, <em>with receipts.</em></h1>
          <p>See the invoice, who approved it and who received the goods.</p>
          <div className="row wrap" style={{ gap: 14 }}>
            <Link href={`/campaign/${urgent.slug}`} className="btn gold"><svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden><path d="M12 20.5s-7.5-4.6-9.2-9.6C1.6 7.3 4 4 7.4 4c2 0 3.5 1.1 4.6 2.7C13.1 5.1 14.6 4 16.6 4 20 4 22.4 7.3 21.2 10.9 19.5 15.9 12 20.5 12 20.5Z" /></svg> Donate now</Link>
            <Link href="/sandbox#cheat" className="btn outline"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6L12 3Z" /></svg> Try to cheat it</Link>
          </div>
          <div className="cine-stats">
            <span><b>{state ? <CountUp value={totals.raised} format={money} /> : "—"}</b> raised</span>
            <span><b>{state ? <CountUp value={totals.spent} format={money} /> : "—"}</b> paid to suppliers</span>
            <span><b>{state ? <CountUp value={totals.donors} format={(n) => String(Math.round(n))} /> : "—"}</b> donors</span>
            <span><b>{state ? <CountUp value={totals.held} format={(n) => String(Math.round(n))} /> : "—"}</b> invoices held for review</span>
          </div>
        </div>
        <div className="cine-featured">
          <div className="row between wrap" style={{ marginBottom: 14 }}>
            <h2 className="cine-h2">Featured <em>campaigns</em></h2>
            <a href="#campaigns" className="btn outline sm">All campaigns →</a>
          </div>
          <div className="cine-cards">
            {featured.map((m) => {
              const c = byId.get(m.id);
              const raised = c?.raised ?? 0;
              const goal = c?.goal ?? m.goalUsd;
              const status = raised >= goal ? "funded" : m.urgent ? "urgent" : "ongoing";
              const donors = new Set(state?.donations.filter((d) => d.campaign === m.id).map((d) => d.donor)).size;
              return (
                <Link key={m.id} href={`/campaign/${m.slug}`} className="cine-card">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={m.photo} alt="" />
                  <span className={`cine-badge ${status}`}>{status === "urgent" ? "● Urgent" : status === "funded" ? "Funded" : "● Ongoing"}</span>
                  <div className="cine-card-body">
                    <b>{m.title}</b>
                    <span className="cine-card-blurb"><span className="cine-loc"><svg className="ic" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 21s-7-6.1-7-11.5A7 7 0 0 1 19 9.5C19 14.9 12 21 12 21Z" /><circle cx="12" cy="9.5" r="2.5" /></svg> {m.location.split(",")[0]}</span> {m.blurb}</span>
                    <div className={`cine-bar ${status}`}><i style={{ width: Math.min(100, (raised / goal) * 100) + "%" }} /></div>
                    <div className="row between">
                      <span translate="no"><b>{usd(raised)}</b> / {usd(goal)}</span>
                      <span className="cine-donors"><svg className="ic" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><circle cx="9" cy="8" r="3.2" /><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5" /><path d="M16 5.2a3 3 0 0 1 0 5.6M17.5 14.3c1.7.6 2.8 2.2 3 4.7" /></svg> {donors} {donors === 1 ? "donor" : "donors"}</span>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      </section>
      <ReceiptPath state={state} />
      <DisasterAlerts />

      {publicKey && (
        <div style={{ marginTop: 20 }}>
          <WalletCard />
        </div>
      )}

      <LiveTicker hideSandbox />

      {error && !state && <div className="card pad" style={{ marginTop: 20 }}>Could not reach Solana devnet: {error}</div>}

      <div className="section-title" id="campaigns">
        <div>
          <h2>All <em>campaigns</em></h2>
        </div>
        <div className="filter">
          <button className={cat === null ? "on" : ""} onClick={() => setCat(null)}>All</button>
          {CATEGORIES.map((c, i) => (
            <button key={c.key} className={cat === i ? "on" : ""} onClick={() => setCat(i)}>
              <CatGlyph k={c.key} /> {c.label}
            </button>
          ))}
        </div>
      </div>
      <div className="cards">
        {list.map((m) => <CampaignCard key={m.id} meta={m} c={byId.get(m.id)} />)}
      </div>

      <section className="trace" id="trace" style={{ marginTop: 40 }}>
        <div>
          <h2 style={{ fontSize: 28 }}>Trace your donations</h2>
          <p>Each gift gets a public receipt. Each payout is tied to an invoice hash, an AI risk score and the signers who approved it.</p>
          <div className="flow">
            <div><i>1</i> You donate with Phantom. A receipt is written on chain.</div>
            <div><i>2</i> Funds wait in the campaign vault, owned by the program, not a person.</div>
            <div><i>3</i> The AI Auditor scores each invoice and can hold it.</div>
            <div><i>4</i> Signers approve or veto. Only then is the supplier paid.</div>
          </div>
        </div>
        <TraceMap />
      </section>

      <div className="section-title">
        <div>
          <h2>Latest <em>donations</em></h2>
        </div>
        <Link href="/ledger" className="btn ghost sm">Full ledger</Link>
      </div>
      <div className="card pad">
        {(state?.donations ?? []).filter((d) => isPublic(d.campaign)).slice(0, 6).map((d) => (
          <div className="li" key={d.pda}>
            <div>
              <b>{usd(d.amount)}</b> to {campaignName(d.campaign)}
              <div className="note mono">{short(d.donor)} · {ago(d.time)}</div>
            </div>
            <span className="chip ok">Receipt #{d.index + 1}</span>
          </div>
        ))}
        {!state && <div className="note">Loading the ledger…</div>}
      </div>
      </div>
      <ActivityFeed hideSandbox />
    </div>
  );
}

function TraceMap() {
  // Abstract dot-grid map with campaign pins and flows into a central vault.
  const dots = [];
  for (let y = 0; y < 14; y++)
    for (let x = 0; x < 34; x++) {
      const inside = Math.abs((x - 17) / 17) ** 2 + Math.abs((y - 7) / 6.2) ** 2 < 1.05 && !(x < 4 && y < 5);
      if (inside) dots.push(<circle key={`${x}-${y}`} cx={20 + x * 16} cy={20 + y * 16} r={1.8} fill="rgba(255,255,255,.22)" />);
    }
  const vault = { x: 290, y: 130 };
  return (
    <svg viewBox="0 0 580 270" role="img" aria-label="Map of campaigns with funds flowing through the vault">
      {dots}
      {CAMPAIGNS.map((m) => {
        const x = 20 + (m.pin.x / 100) * 540;
        const y = 20 + (m.pin.y / 100) * 220;
        return (
          <g key={m.id}>
            <path d={`M${vault.x},${vault.y} Q${(x + vault.x) / 2},${Math.min(y, vault.y) - 40} ${x},${y}`} fill="none" stroke="rgba(243,201,138,.55)" strokeWidth={1.5} strokeDasharray="4 5">
              <animate attributeName="stroke-dashoffset" from="18" to="0" dur="1.6s" repeatCount="indefinite" />
            </path>
            <circle cx={x} cy={y} r={m.urgent ? 9 : 6} fill={m.urgent ? "#ff5d73" : "#f3c98a"} />
            <circle cx={x} cy={y} r={m.urgent ? 16 : 11} fill="none" stroke={m.urgent ? "#ff5d73" : "#f3c98a"} opacity={0.4} />
            <text x={x + 12} y={y + 4} fill="#efeaff" fontSize="11" fontWeight={600}>{m.location.split(",")[0]}</text>
          </g>
        );
      })}
      <rect x={vault.x - 34} y={vault.y - 16} width={68} height={32} rx={10} fill="#fff" />
      <text x={vault.x} y={vault.y + 5} textAnchor="middle" fontSize="12" fontWeight={800} fill="#5a2a10">Vault</text>
    </svg>
  );
}
