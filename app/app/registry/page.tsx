"use client";
// The v6 registries: who may be an independent signer, which suppliers can be paid, and who may
// confirm a delivery. Read straight from Solana.
import Link from "next/link";
import { useChain } from "@/lib/useChain";
import { explorer, short } from "@/lib/chain";
import { DESK, SANDBOX_DESK } from "@/lib/orgTypes";
import { ApplyForms, RegistryList } from "@/components/Registry";

export default function RegistryPage() {
  const { state } = useChain();
  const reg = state?.registry;
  return (
    <>
      <div className="section-title page-hero">
        <div>
          <h1 style={{ fontSize: 30 }}>Who can sign, who can be paid, who confirms delivery</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 760 }}>
            On campaigns with the <b>new rules</b>, the program on Solana pays only a supplier listed here, never the charity or one of its signers, and every payout
            needs the approval of an independent signer listed here. Entries are verified by the verification desk&apos;s own key{" "}
            <a className="x mono" href={explorer("address", DESK)} target="_blank" rel="noreferrer">{short(DESK)}</a>, which is not the AI Auditor and is not held by
            WhiteDon&apos;s server. Entries marked &quot;sandbox&quot; come from the test registrar{" "}
            <a className="x mono" href={explorer("address", SANDBOX_DESK)} target="_blank" rel="noreferrer">{short(SANDBOX_DESK)}</a>, a key WhiteDon&apos;s server does hold; they work only in test campaigns. It is used by the sample campaigns and the <Link className="x" href="/sandbox">role sandbox</Link>: made-up test roles, not real people or companies.
          </p>
        </div>
      </div>
      {!reg ? (
        <div className="card pad note">Reading the registry from Solana…</div>
      ) : (
        <div className="c-grid" style={{ marginTop: 0 }}>
          <RegistryList reg={reg} />
          <aside style={{ alignSelf: "start", position: "sticky", top: 90 }}>
            <ApplyForms reg={reg} />
          </aside>
        </div>
      )}
    </>
  );
}
