"use client";
import Link from "next/link";
import { useMemo } from "react";
import { CINE_PHOTO, LEAD_ID, SHOWCASE_IDS, metaById, type CampaignMeta } from "@/lib/catalog";
import { publicTotals } from "@/lib/publicTotals";
import { usd, short } from "@/lib/chain";
import { useChain } from "@/lib/useChain";
import { CampaignCard, ago, campaignName } from "@/components/Bits";
import WalletCard from "@/components/WalletCard";
import { ActivityFeed, CountUp, LiveTicker, money } from "@/components/Motion";
import DisasterAlerts from "@/components/DisasterAlerts";
import { useWallet } from "@solana/wallet-adapter-react";
import { QUIET_NAME, hidden, useQuiet } from "@/lib/quiet";
import { ELIGIBILITY_NOTE, zakatEligible } from "@/lib/zakat";
import ReceiptPath from "@/components/ReceiptPath";

/** Zakat first: the home page shows the sample campaigns the program accepts zakat for (by their on-chain
 *  category); the voluntary (sadaqah) campaigns have their own page, /sadaqah. No demo replays, sandbox runs or archive. */
const SHOW = SHOWCASE_IDS.map((id) => metaById(id)) as CampaignMeta[];
const LEAD = metaById(LEAD_ID)!;

export default function Home() {
  const { state, error } = useChain();
  const { publicKey } = useWallet();
  const byId = useMemo(() => new Map(state?.campaigns.map((c) => [c.id, c]) ?? []), [state]);

  const totals = useMemo(() => publicTotals(state), [state]);
  const quiet = useQuiet();
  const me = publicKey?.toBase58();
  const byUrgent = (a: CampaignMeta, b: CampaignMeta) => Number(b.urgent) - Number(a.urgent);
  const zakatList = SHOW.filter((m) => zakatEligible(m.category)).sort(byUrgent);
  const sadaqahList = SHOW.filter((m) => !zakatEligible(m.category)).sort(byUrgent);
  const featured = zakatList.slice(0, 3);
  void LEAD;
  // only the campaigns this page shows: test, sandbox and demo campaigns on the shared devnet program stay out
  const zakatIn = useMemo(() => (state?.campaigns ?? []).filter((c) => SHOW.some((m) => m.id === c.id)).reduce((t, c) => ({ raised: t.raised + c.zakatRaised, spent: t.spent + (c.zakatSpent ?? 0) }), { raised: 0, spent: 0 }), [state]);
  const lastAudit = totals.invoices.filter((i) => i.note).sort((a, b) => (b.note!.at - a.note!.at))[0];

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
          <p>See who your zakat reached, and the proof.</p>
          <div className="row wrap" style={{ gap: 14 }}>
            <Link href="/zakat/calculator" className="btn gold"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M8 7h8M8 11h2M12 11h2M16 11h0M8 15h2M12 15h2M8 18h2M12 18h4" /></svg> Calculate my zakat</Link>
            <Link href="/zakat/wallet" className="btn outline">Pay my zakat</Link>
            <Link href="/impact" className="btn outline">See where it went</Link>
          </div>
          <div className="cine-stats">
            <span><b>{state ? <CountUp value={zakatIn.raised} format={money} /> : "—"}</b> test zakat received</span>
            <span><b>{state ? <CountUp value={zakatIn.spent} format={money} /> : "—"}</b> test zakat paid out</span>
            <span><b>{state ? <CountUp value={totals.donors} format={(n) => String(Math.round(n))} /> : "—"}</b> test donors</span>
            <span><b>{state ? <CountUp value={totals.heldNow} format={(n) => String(Math.round(n))} /> : "—"}</b> {totals.heldNow === 1 ? "invoice" : "invoices"} held right now</span>
          </div>
        </div>
        <div className="cine-featured">
          <div className="row between wrap" style={{ marginBottom: 14 }}>
            <h2 className="cine-h2">Sample <em>zakat campaigns</em></h2>
            <a href="#campaigns" className="btn outline sm">All zakat campaigns →</a>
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

      <LiveTicker publicOnly />

      {error && !state && <div className="card pad" style={{ marginTop: 20 }}>Could not reach Solana devnet: {error}</div>}

      <div className="section-title" id="campaigns">
        <div>
          <h2>Sample <em>zakat campaigns</em></h2>
          <p className="note" style={{ margin: "4px 0 0" }}>Made-up causes and places, run with test dollars.</p>
        </div>
      </div>
      <div className="fund-head">
        <p className="note">The program on Solana accepts zakat only for these causes, and each purchase names its class of recipients (asnaf). {ELIGIBILITY_NOTE} <Link className="x" href="/zakat#asnaf">The eight asnaf</Link></p>
      </div>
      <div className="cards">
        {zakatList.map((m) => <CampaignCard key={m.id} meta={m} c={byId.get(m.id)} />)}
      </div>
      <div className="fund-head">
        <p className="note">Want to give beyond your zakat? {sadaqahList.length} voluntary (sadaqah) campaigns are on their own page. <Link className="x" href="/sadaqah">Sadaqah campaigns →</Link> You can also add sadaqah to a zakat payment in the same signature.</p>
      </div>

      <section className="trace" id="trace" style={{ marginTop: 40 }}>
        <div>
          <h2 style={{ fontSize: 28 }}>Trace your zakat</h2>
          <p>Each payment gets a public receipt. Each payout is tied to an invoice hash, an AI risk score and the signers who approved it.</p>
          <div className="flow">
            <div><i>1</i> You pay zakat from your own wallet, with your intention. A receipt is written on chain.</div>
            <div><i>2</i> Funds wait in the campaign vault, owned by the program, not a person.</div>
            <div><i>3</i> The AI Auditor scores each invoice and can hold it.</div>
            <div><i>4</i> Signers approve or veto. Only then is the supplier paid.</div>
          </div>
        </div>
        <TraceMap />
      </section>

      <div className="section-title">
        <div>
          <h2>Latest <em>payments</em></h2>
        </div>
        <Link href="/ledger" className="btn ghost sm">Full ledger</Link>
      </div>
      <div className="card pad">
        {totals.donations.slice(0, 6).map((d) => (
          <div className="li" key={d.pda}>
            <div>
              <b>{hidden(quiet, d, me) ? "A gift" : usd(d.amount)}</b> to {campaignName(d.campaign)}
              <div className="note mono">{hidden(quiet, d, me) ? QUIET_NAME : short(d.donor)} · {ago(d.time)}</div>
            </div>
            <span className="chip ok">Receipt #{d.index + 1}</span>
          </div>
        ))}
        {!state && <div className="note">Loading the ledger…</div>}
      </div>
      </div>
      <ActivityFeed publicOnly />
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
      {SHOW.map((m) => {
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
