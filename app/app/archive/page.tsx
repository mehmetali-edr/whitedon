"use client";
import Link from "next/link";
import { CampaignCard } from "@/components/Bits";
import { ARCHIVE } from "@/lib/catalog";
import { useChain } from "@/lib/useChain";

/** Earlier sample campaigns (the first version's, and two rebuilt new-rules samples), kept reachable because their accounts stay on devnet. */
export default function Archive() {
  const { state } = useChain();
  return (
    <>
      <div className="section-title page-hero">
        <div>
          <h1 style={{ fontSize: 30 }}>Archive: earlier samples</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 720 }}>
            Sample campaigns from the first version of WhiteDon. They ran before the independent signer, the supplier registry and the delivery witness existed, and WhiteDon&apos;s
            own test keys signed every step. They were test runs with test dollars, they do not count in any total, and they take no new gifts.
          </p>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 720 }}>
            Also here: the first new-rules samples of the saplings and scholarships campaigns. Their invoices were paid to the test food supplier, so both
            were rebuilt with a fitting test supplier. Gifts and receipts made to them stay on Solana and on your impact page.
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
