"use client";
import Link from "next/link";
import { CampaignCard } from "@/components/Bits";
import { ARCHIVE } from "@/lib/catalog";
import { useChain } from "@/lib/useChain";

/** The first version's sample campaigns, kept reachable because their accounts stay on devnet. */
export default function Archive() {
  const { state } = useChain();
  return (
    <>
      <div className="section-title page-hero">
        <div>
          <h1 style={{ fontSize: 30 }}>Archive: first version, old rules</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 720 }}>
            Sample campaigns from the first version of WhiteDon. They ran before the independent signer, the supplier registry and the delivery witness existed, and WhiteDon&apos;s
            own test keys signed every step. They were test runs with test dollars, they do not count in any total, and they take no new gifts.
          </p>
        </div>
        <Link className="btn white" href="/#campaigns">Current sample campaigns</Link>
      </div>
      <div className="cards">
        {ARCHIVE.map((m) => <CampaignCard key={m.id} meta={m} c={state?.campaigns.find((c) => c.id === m.id)} />)}
      </div>
    </>
  );
}
