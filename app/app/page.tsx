"use client";
import Link from "next/link";
import { useMemo } from "react";
import { CINE_PHOTO, LEAD_ID, SHOWCASE_IDS, metaById, type CampaignMeta } from "@/lib/catalog";
import { publicTotals } from "@/lib/publicTotals";
import { usd, short } from "@/lib/chain";
import { useChain } from "@/lib/useChain";
import { CampaignCard, ago, campaignName } from "@/components/Bits";
import WalletCard from "@/components/WalletCard";
import { ActivityFeed, CountUp, money } from "@/components/Motion";
import DisasterAlerts from "@/components/DisasterAlerts";
import { useWallet } from "@solana/wallet-adapter-react";
import { QUIET_NAME, hidden, useQuiet } from "@/lib/quiet";
import { ELIGIBILITY_NOTE, zakatEligible } from "@/lib/zakat";
import ReceiptPath from "@/components/ReceiptPath";
import CardPayButton from "@/components/CardPayButton";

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
        </Link>
        <div className="cine-copy">
          <h1>Trust, <em>with receipts.</em></h1>
          <p>See who your zakat reached, and the proof.</p>
          <div className="row wrap" style={{ gap: 14 }}>
            <Link href="/zakat/calculator" className="btn gold"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M8 7h8M8 11h2M12 11h2M16 11h0M8 15h2M12 15h2M8 18h2M12 18h4" /></svg> Calculate my zakat</Link>
            <Link href="/zakat/wallet" className="btn outline">Pay my zakat</Link>
            <CardPayButton purpose="zakat" from="home" variant="outline" />
            <Link href="/impact" className="btn outline">See where it went</Link>
          </div>
          <div className="cine-stats">
            <span><b>{state ? <CountUp value={zakatIn.raised} format={money} /> : "—"}</b> test zakat received</span>
            <span><b>{state ? <CountUp value={zakatIn.spent} format={money} /> : "—"}</b> test zakat paid out</span>
            <span><b>{state ? <CountUp value={totals.donors} format={(n) => String(Math.round(n))} /> : "—"}</b> test donors</span>
            <span><b>{state ? <CountUp value={totals.heldNow} format={(n) => String(Math.round(n))} /> : "—"}</b> {totals.heldNow === 1 ? "invoice" : "invoices"} held right now</span>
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

      {error && !state && <div className="card pad" style={{ marginTop: 20 }}>Could not reach Solana devnet: {error}</div>}

      <div className="section-title" id="campaigns">
        <div>
          <h2>Sample <em>zakat campaigns</em></h2>
          <p className="note" style={{ margin: "4px 0 0" }}>Made-up causes and places, run with test dollars. Zakat goes only to causes like these, and each purchase names who it serves (<Link className="x" href="/zakat#asnaf">asnaf</Link>).</p>
        </div>
      </div>
      <div className="cards">
        {zakatList.map((m) => <CampaignCard key={m.id} meta={m} c={byId.get(m.id)} />)}
      </div>
      <div className="fund-head">
        <p className="note">Giving beyond zakat? <Link className="x" href="/sadaqah">{sadaqahList.length} sadaqah campaigns →</Link></p>
      </div>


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

