"use client";
// Zakat hub: where zakat can go (the campaigns the program accepts it for), the eight asnaf,
// and the way into the calculator and the zakat wallet. /faith (other traditions) still works
// but is no longer linked from the menu.
import { IconCalc, IconMoonStar } from "@/components/Icons";
import Link from "next/link";
import ZakatPayLink from "@/components/ZakatPayLink";
import { CAMPAIGNS, CATEGORIES, SHOWCASE_IDS } from "@/lib/catalog";
import { useChain } from "@/lib/useChain";
import { ASNAF, ELIGIBILITY_NOTE, SADAQAH_WHY, asnafOf, zakatEligible, type AsnafKey } from "@/lib/zakat";
import { NOT_COLLECTOR } from "@/lib/zakatLabel";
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
            <ZakatPayLink className="giving-calculator"><IconMoonStar /> Give zakat</ZakatPayLink>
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
      <p className="note">{NOT_COLLECTOR} {ELIGIBILITY_NOTE}</p>
      <div className="z-campaigns">
        {zakat.map((m) => <CampaignCard goalOnlyWhenMissing key={m.id} meta={m} c={state?.campaigns.find((c) => c.id === m.id)} />)}
      </div>

      <section className="z-list" id="asnaf">
        <h2>Who can receive zakat?</h2>
        <div className="clean-line">
          <p className="note">The eight groups (asnaf) in the Qur’an (9:60).</p>
          <b className="served">✓ Supported by current campaigns</b>
        </div>
        <ul className="recipients">
          {ASNAF.map((a, i) => (
            <li key={a.key}>
              <span aria-hidden="true">{String(i+1).padStart(2,"0")}</span>
              <div><b>{a.en[0].toUpperCase() + a.en.slice(1)}</b><div className="note">{a.name}</div></div>
              {served.has(a.key) && <strong className="served" aria-label="Supported by current campaigns">✓</strong>}
            </li>
          ))}
        </ul>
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
