"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import { useChain } from "@/lib/useChain";
import { usd } from "@/lib/chain";
import { ago, campaignName } from "@/components/Bits";
import { pickReceipt } from "@/components/ReceiptPath";
import { useQuiet } from "@/lib/quiet";
import VerifyFile from "@/components/VerifyFile";

const OK = /^[1-9A-HJ-NP-Za-km-z]{32,90}$/;

export default function TrackSearch() {
  const [ref, setRef] = useState("");
  const router = useRouter();
  const { publicKey } = useWallet();
  const { state } = useChain();
  const mine = useMemo(() => (publicKey && state ? state.donations.filter((d) => d.donor === publicKey.toBase58()).slice(0, 8) : []), [publicKey, state]);
  const v = ref.trim();
  const quiet = useQuiet();
  const sample = pickReceipt(state, undefined, quiet);
  return (
    <>
      <div className="section-title page-hero">
        <div>
          <h1 style={{ fontSize: 30 }}>Follow a gift to the supplier it paid</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 700 }}>
            Paste the Solana transaction signature of your donation, or its receipt address. You get every step: the vault, the invoice, the AI Auditor, each signature, the payout and the delivery photo.
          </p>
        </div>
      </div>
      <div className="grid wide-pair" style={{ gap: 18, maxWidth: 720 }}>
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
          {state && !mine.length && sample && (
            <div className="note">No donation yet? See the <Link className="x" href={sample.track}>sample gift, from the vault to the delivery →</Link></div>
          )}
        </div>
        <VerifyFile />
      </div>
    </>
  );
}
