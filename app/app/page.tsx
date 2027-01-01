"use client";
import Link from "next/link";
import ZakatPayLink from "@/components/ZakatPayLink";
import { useMemo, useState } from "react";
import { SHOWCASE_IDS, metaById, type CampaignMeta } from "@/lib/catalog";
import { publicTotals } from "@/lib/publicTotals";
import { usd, short } from "@/lib/chain";
import { useChain } from "@/lib/useChain";
import { ago, campaignName } from "@/components/Bits";
import WalletCard from "@/components/WalletCard";
import { ActivityFeed, CountUp, money } from "@/components/Motion";
import DisasterAlerts from "@/components/DisasterAlerts";
import { useWallet } from "@solana/wallet-adapter-react";
import { QUIET_NAME, hidden, useQuiet } from "@/lib/quiet";
import { zakatEligible } from "@/lib/zakat";
import CampaignShelf from "@/components/CampaignShelf";
import { IconCalc, IconShield } from "@/components/Icons";
import ReceiptPath from "@/components/ReceiptPath";
import CardPayButton from "@/components/CardPayButton";
import { donorLabel } from "@/lib/settlement/label";
import { SIM_LINE } from "@/lib/simGifts";

const SHOW = SHOWCASE_IDS.map((id) => metaById(id)) as CampaignMeta[];

const HERO_RECEIPTS = (<><h1>Trust, <em>with receipts.</em></h1><p>See what your zakat paid for, and the proof.</p></>);

export default function Home() {
  const [alertsOpen, setAlertsOpen] = useState(false);
  // the delivery proof is the point of the page: open from the start
  const [pathOpen, setPathOpen] = useState(true);
  const { state, error } = useChain();
  const { publicKey } = useWallet();
  const byId = useMemo(() => new Map(state?.campaigns.map((c) => [c.id, c]) ?? []), [state]);

  const totals = useMemo(() => publicTotals(state), [state]);
  const quiet = useQuiet();
  const me = publicKey?.toBase58();
  const byUrgent = (a: CampaignMeta, b: CampaignMeta) => Number(b.urgent) - Number(a.urgent);
  const zakatList = SHOW.filter((m) => zakatEligible(m.category)).sort(byUrgent);
  const sadaqahList = SHOW.filter((m) => !zakatEligible(m.category)).sort(byUrgent);
  // only the campaigns this page shows: test, sandbox and demo campaigns on the shared devnet program stay out
  const zakatIn = useMemo(
    () =>
      (state?.campaigns ?? [])
        .filter((c) => SHOW.some((m) => m.id === c.id))
        .reduce((t, c) => ({ raised: t.raised + c.zakatRaised, spent: t.spent + (c.zakatSpent ?? 0) }), {
          raised: 0,
          spent: 0,
        }),
    [state],
  );
  const lastAudit = totals.invoices.filter((i) => i.note).sort((a, b) => b.note!.at - a.note!.at)[0];

  return (
    <>
      <section className="giving-hero">
        <img fetchPriority="high" src="/giving/relief.webp" alt="" width={2172} height={724} />
        <div className="giving-width">
          {HERO_RECEIPTS}
          <div className="giving-ctas">
            <ZakatPayLink className="giving-primary">Give your zakat</ZakatPayLink>
            <Link className="giving-calculator" href="/zakat/calculator">
              <IconCalc />
              Calculate zakat
            </Link>
            <CardPayButton purpose="zakat" from="home" buttonClass="giving-calculator" note="Test, no real money" />
          </div>
        </div>
      </section>
      <CampaignShelf campaigns={[...zakatList, ...sadaqahList]} byId={byId} />
      <div className="giving-width giving-details">
        <section className="giving-transparency">
          <h2>Follow your zakat</h2>
          <Link href="/impact">My impact</Link>
          {state && (
            <div className="giving-stats">
              <span>
                <b>{state ? <CountUp value={zakatIn.raised} format={money} /> : "—"}</b> test zakat received
              </span>
              <span>
                <b>{state ? <CountUp value={zakatIn.spent} format={money} /> : "—"}</b> test zakat paid out
              </span>
              <span>
                <b>{state ? <CountUp value={totals.donors} format={(n) => String(Math.round(n))} /> : "—"}</b> test
                donors
              </span>
              <span>
                <b>{state ? <CountUp value={totals.heldNow} format={(n) => String(Math.round(n))} /> : "—"}</b>{" "}
                {totals.heldNow === 1 ? "invoice" : "invoices"} held right now
              </span>
            </div>
          )}
          {state && totals.simulated > 0 && <div className="note">{SIM_LINE(usd(totals.simulated))} in test tokens, sent to the campaign vaults on Solana devnet by the WhiteDon settlement partner (test). Not in the figures above: no donor, gift or zakat is counted for them.</div>}
          <Link href="/review" className="giving-audit">
            <IconShield />
            AI Auditor
            {lastAudit?.note && (
              <span>
                Latest risk score {lastAudit.note.score}/100 (
                {lastAudit.status === "vetoed"
                  ? "vetoed"
                  : lastAudit.status === "paid"
                    ? "paid"
                    : lastAudit.note.hold
                      ? "held"
                      : "fair"}
                )
              </span>
            )}
          </Link>
        </section>
        <details className="giving-updates" open onToggle={(e) => setPathOpen(e.currentTarget.open)}>
          <summary>Delivery proof</summary>
          {pathOpen && <ReceiptPath state={state} />}
        </details>
        <details className="giving-updates" onToggle={(e) => setAlertsOpen(e.currentTarget.open)}>
          <summary>Disaster alerts</summary>
          {alertsOpen && <DisasterAlerts />}
        </details>
        {publicKey && (
          <div style={{ marginTop: 20 }}>
            <WalletCard />
          </div>
        )}

        {error && !state ? (
          <p className="giving-offline" role="status">
            Reconnecting to Solana devnet…{" "}
            <Link className="x" href="/ledger">
              Open ledger
            </Link>
          </p>
        ) : (
          <div className="giving-ledger">
            <section>
              <div className="section-title">
                <div>
                  <h2>Latest payments</h2>
                </div>
                <Link href="/ledger" className="btn ghost sm">
                  Full ledger
                </Link>
              </div>
              <div className="card pad">
                {totals.donations.slice(0, 6).map((d) => (
                  <div className="li" key={d.pda}>
                    <div>
                      <b>{hidden(quiet, d, me) ? "A gift" : usd(d.amount)}</b> to {campaignName(d.campaign)}
                      <div className="note mono">
                        {hidden(quiet, d, me) ? QUIET_NAME : donorLabel(d.donor)} ({ago(d.time)})
                      </div>
                    </div>
                    <span className="chip ok">Receipt #{d.index + 1}</span>
                  </div>
                ))}
                {!state && <div className="note">Loading the ledger…</div>}
              </div>
            </section>
            <ActivityFeed publicOnly />
          </div>
        )}
      </div>
    </>
  );
}
