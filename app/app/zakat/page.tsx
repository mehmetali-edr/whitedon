"use client";
// Zakat hub: where zakat can go (the campaigns the program accepts it for), the eight asnaf,
// and the way into the calculator and the zakat wallet. /faith (other traditions) still works
// but is no longer linked from the menu.
import { IconCalc, IconMoonStar } from "@/components/Icons";
import Link from "next/link";
import { CAMPAIGNS, CATEGORIES, SHOWCASE_IDS } from "@/lib/catalog";
import { useChain } from "@/lib/useChain";
import { ASNAF, ELIGIBILITY_NOTE, SADAQAH_WHY, asnafOf, zakatEligible, type AsnafKey } from "@/lib/zakat";
import { CampaignCard } from "@/components/Bits";

export default function Zakat() {
  const { state } = useChain();
  // the sample campaigns only: no sandbox runs or test campaigns
  const zakat = CAMPAIGNS.filter((m) => SHOWCASE_IDS.includes(m.id) && zakatEligible(m.category));
  const served = new Set<AsnafKey>(zakat.flatMap((m) => asnafOf(m)));
  const sadaqahCats = [...new Set(CAMPAIGNS.filter((m) => !zakatEligible(m.category)).map((m) => m.category))];
  return (
    <div className="z-hub">
      <section className="z-banner">
        <div>
          <h1>Give your zakat<br />with confidence</h1>
          <p>Calculate your zakat, choose a cause in the zakat category and follow your gift through WhiteDon’s public ledger.</p>
          <div className="giving-ctas">
            <Link className="giving-primary" href="/zakat/calculator"><IconCalc /> Calculate zakat</Link>
            <Link className="giving-calculator" href="/zakat/wallet"><IconMoonStar /> Give zakat</Link>
          </div>
        </div>
        <img src="/giving/zakat-giving.webp" fetchPriority="high" width="1280" height="853" alt="" />
      </section>
      <div className="z-heading">
        <div>
          <h2>Where your zakat can go</h2>
          <p>Sample campaigns with test money</p>
        </div>
        <a href="#asnaf">Who qualifies for zakat? ↓</a>
      </div>
      <p className="note">{ELIGIBILITY_NOTE}</p>
      <div className="z-campaigns">
        {zakat.map((m) => <CampaignCard goalOnlyWhenMissing key={m.id} meta={m} c={state?.campaigns.find((c) => c.id === m.id)} />)}
      </div>

      <section className="z-list" id="asnaf" style={{ marginTop: 24, display: "grid", gap: 12 }}>
        <h2 style={{ fontSize: 20 }}>The eight asnaf</h2>
        <p className="note" style={{ margin: 0 }}>The Qur&apos;an (9:60) names eight classes of people who may receive zakat. WhiteDon&apos;s campaigns serve the marked ones today.</p>
        <div className="asnaf-grid">
          {ASNAF.map((a) => (
            <div key={a.key} className={`asnaf ${served.has(a.key) ? "on" : ""}`}>
              <b>{a.name}</b>
              <span className="note">{a.en}</span>
              {served.has(a.key) && <span className="fund-tag zakat">On WhiteDon</span>}
            </div>
          ))}
        </div>
      </section>

      <details className="z-list" style={{ marginTop: 16, display: "grid", gap: 8 }}>
        <summary style={{ cursor: "pointer", fontWeight: 700, marginBottom: 14 }}>Which causes are sadaqah only?</summary>
        <ul className="note" style={{ margin: 0, paddingLeft: 18 }}>
          {sadaqahCats.map((c) => <li key={c}><b>{CATEGORIES[c].label}:</b> {SADAQAH_WHY[c] ?? "not a zakat class"}.</li>)}
        </ul>

      </details>
      <div className="z-links">
        <Link href="/zakat/calculator#wallets">Add my wallets</Link>
        <Link href="/zakat/statement">Zakat statement</Link>
      </div>
    </div>
  );
}
