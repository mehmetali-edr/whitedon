"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import { useChain } from "@/lib/useChain";
import { usd } from "@/lib/chain";
import { ago, campaignName } from "@/components/Bits";
import VerifyFile from "@/components/VerifyFile";

const OK = /^[1-9A-HJ-NP-Za-km-z]{32,90}$/;

export default function TrackSearch() {
  const [ref, setRef] = useState("");
  const router = useRouter();
  const { publicKey } = useWallet();
  const { state } = useChain();
  const mine = useMemo(() => (publicKey && state ? state.donations.filter((d) => d.donor === publicKey.toBase58()).slice(0, 8) : []), [publicKey, state]);
  const v = ref.trim();
  return (
    <>
      <div className="section-title page-hero">
        <div>
          <span className="eyebrow">Track your donation</span>
          <h1 style={{ fontSize: 30 }}>Follow a gift to the supplier it paid</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 700 }}>
            Paste the Solana transaction signature of your donation, or its receipt address. You get every step: the vault, the invoice, the AI Auditor, each signature, the payout and the delivery photo.
          </p>
        </div>
      </div>
      <div className="grid" style={{ gap: 18, maxWidth: 720 }}>
        <div className="card pad grid" style={{ gap: 10 }}>
          <input className="input mono" placeholder="Transaction signature or receipt address" value={ref} onChange={(e) => setRef(e.target.value)} onKeyDown={(e) => e.key === "Enter" && OK.test(v) && router.push("/track/" + v)} />
          <button className="btn" style={{ justifySelf: "start" }} disabled={!OK.test(v)} onClick={() => router.push("/track/" + v)}>Show the timeline</button>
          {mine.length > 0 && (
            <div className="grid" style={{ gap: 4 }}>
              <span className="note">Your recent donations</span>
              {mine.map((d) => (
                <Link key={d.pda} className="li x" href={"/track/" + d.pda}>
                  <span>{usd(d.amount, 2)} to {campaignName(d.campaign)}</span>
                  <span className="note">{ago(d.time)} →</span>
                </Link>
              ))}
            </div>
          )}
          {state && !mine.length && state.donations[0] && (
            <div className="note">No donation yet? See a recent one: <Link className="x" href={"/track/" + state.donations[0].pda}>{usd(state.donations[0].amount, 2)} to {campaignName(state.donations[0].campaign)} →</Link></div>
          )}
        </div>
        <VerifyFile />
      </div>
    </>
  );
}
