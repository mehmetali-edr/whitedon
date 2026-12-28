"use client";
// Voluntary giving (sadaqah): the sample campaigns the program does not accept zakat for (by their
// on-chain category). Zakat comes first on the home page; this page keeps ordinary gifts one click away.
import Link from "next/link";
import { useMemo } from "react";
import { CampaignCard } from "@/components/Bits";
import { SHOWCASE_IDS, metaById, type CampaignMeta } from "@/lib/catalog";
import { useChain } from "@/lib/useChain";
import { zakatEligible } from "@/lib/zakat";
import CardPayButton from "@/components/CardPayButton";

const SHOW = SHOWCASE_IDS.map((id) => metaById(id)) as CampaignMeta[];

export default function Sadaqah() {
  const { state } = useChain();
  const byId = useMemo(() => new Map(state?.campaigns.map((c) => [c.id, c]) ?? []), [state]);
  const list = SHOW.filter((m) => !zakatEligible(m.category)).sort((a, b) => Number(b.urgent) - Number(a.urgent));
  return (
    <>
      <div className="section-title page-hero">
        <div>
          <h1 style={{ fontSize: 30 }}>Sadaqah</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 720 }}>
            Voluntary giving, beyond zakat. The program on Solana does not take zakat for these causes, so they are here
            rather than with the zakat campaigns. Every gift gets the same public receipt and the same invoice checks.
          </p>
        </div>
        <div className="row wrap" style={{ gap: 10, alignItems: "flex-start" }}>
          <CardPayButton purpose="sadaqah" from="sadaqah" label="Give sadaqah by card or Aani" />
          <Link className="btn white" href="/zakat">Zakat first →</Link>
        </div>
      </div>
      <div className="cards">
        {list.map((m) => <CampaignCard key={m.id} meta={m} c={byId.get(m.id)} />)}
      </div>
      <p className="note" style={{ marginTop: 18 }}>Made-up causes and places, run with test dollars. <Link className="x" href="/archive">Archive: first version, old rules</Link></p>
    </>
  );
}
