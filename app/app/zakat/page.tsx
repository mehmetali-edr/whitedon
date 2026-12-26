"use client";
// Zakat hub: where zakat can go (the campaigns the program accepts it for), the eight asnaf,
// and the way into the calculator and the zakat wallet. /faith (other traditions) still works
// but is no longer linked from the menu.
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
    <>
      <div className="section-title page-hero">
        <div>
          <h1 style={{ fontSize: 30 }}>Zakat, with receipts</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 700 }}>
            Your zakat is recorded on Solana with its own label, and the WhiteDon program lets it reach only causes that serve a class of zakat recipients. You can see who it reached and the proof.
          </p>
        </div>
        <div className="row wrap" style={{ gap: 8 }}>
          <Link className="btn white" href="/zakat/calculator">Calculate my zakat</Link>
          <Link className="btn white" href="/zakat/calculator#wallets">+ Add my wallets</Link>
          <Link className="btn" href="/zakat/wallet">Zakat wallet →</Link>
        </div>
      </div>

      <div className="fund-head" style={{ marginTop: 0 }}>
        <h3>Where your zakat can go</h3>
        <p className="note">Each campaign names its asnaf. A gift tagged as zakat to any other campaign is refused by the program. {ELIGIBILITY_NOTE}</p>
      </div>
      <div className="cards">
        {zakat.map((m) => <CampaignCard key={m.id} meta={m} c={state?.campaigns.find((c) => c.id === m.id)} />)}
      </div>

      <section className="card pad" id="asnaf" style={{ marginTop: 24, display: "grid", gap: 12 }}>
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

      <section className="card pad" style={{ marginTop: 16, display: "grid", gap: 8 }}>
        <h2 style={{ fontSize: 18 }}>Sadaqah only</h2>
        <ul className="note" style={{ margin: 0, paddingLeft: 18 }}>
          {sadaqahCats.map((c) => <li key={c}><b>{CATEGORIES[c].label}:</b> {SADAQAH_WHY[c] ?? "not a zakat class"}.</li>)}
        </ul>
        <p className="note" style={{ margin: 0 }}>{ELIGIBILITY_NOTE} Please follow the guidance of your own scholar.</p>
      </section>
    </>
  );
}
