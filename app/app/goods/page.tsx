"use client";
import { useState } from "react";
import Link from "next/link";
import { metaById } from "@/lib/catalog";
import { isPublicId } from "@/lib/publicTotals";
import { remaining } from "@/lib/inkindTypes";
import { useInkind } from "@/lib/useInkind";

import { PledgeBox, ShipmentCard, useInkindWallet } from "@/components/Inkind";

export default function Goods() {
  const data = useInkind();
  const { address, connect } = useInkindWallet();
  const [pick, setPick] = useState<{ campaign: number; item: string } | null>(null);
  const mine = data?.shipments.filter((s) => s.mine) ?? [];
  const open = (data?.needs ?? [])
    .filter((n) => isPublicId(n.campaign))
    .map((n) => ({ ...n, left: remaining(data!, n.campaign, n.item) }))
    .filter((n) => n.left > 0)
    .sort((a, b) => b.left / b.target - a.left / a.target);

  return (
    <>
      <div className="section-title page-hero">
        <div>
          <h1 style={{ fontSize: 30 }}>Give a blanket, not just a dollar</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 680 }}>
            Sample need lists for the sample campaigns: try the flow, but please do not post a real parcel. See what each campaign still needs, pledge from your wallet, ship the parcel, and get a receipt the charity signs on Solana when it arrives.
            The auditor warns before you send more than is needed and moves any surplus on to a campaign that still needs it.
          </p>
        </div>
      </div>

      <div className="c-grid">
        <div className="grid" style={{ gap: 16 }}>
          <h2 style={{ fontSize: 19 }}>My parcels</h2>
          {!address && (
            <div className="card pad row between wrap" style={{ gap: 10 }}>
              <span className="note">Connect your wallet to see your parcels. Pledges are tied to your address.</span>
              <button className="btn sm" onClick={() => connect().catch(() => {})}>Connect wallet</button>
            </div>
          )}
          {address && !data && <div className="note">Loading…</div>}
          {address && data && mine.length === 0 && <div className="card pad note">You haven't pledged anything yet. Pick a need on the right.</div>}
          {mine.map((s) => <ShipmentCard key={s.code} s={s} />)}
          {data && data.shipments.some((s) => !s.mine && s.status === "received") && (
            <>
              <h2 style={{ fontSize: 19, marginTop: 8 }}>Recently delivered</h2>
              {data.shipments.filter((s) => !s.mine && s.status === "received").slice(0, 3).map((s) => <ShipmentCard key={s.code} s={s} depot />)}
            </>
          )}
        </div>

        <aside className="stack" style={{ position: "sticky", top: 90 }}>
          {pick ? (
            <div className="card pad grid" style={{ gap: 10 }}>
              <div className="row between">
                <h3 style={{ fontSize: 17 }}>{metaById(pick.campaign)?.title}</h3>
                <button className="btn ghost sm" onClick={() => setPick(null)}>Back</button>
              </div>
              <PledgeBox key={pick.campaign + pick.item} campaign={pick.campaign} item={pick.item} />
            </div>
          ) : (
            <div className="card pad">
              <h3 style={{ fontSize: 17, marginBottom: 6 }}>Needed right now</h3>
              {!data && <div className="note">Loading…</div>}
              {open.map((n) => (
                <div className="li" key={n.campaign + n.item}>
                  <div style={{ minWidth: 0 }}>
                    <b>{n.item}</b>
                    <div className="note"><Link className="x" href={`/campaign/${metaById(n.campaign)!.slug}`}>{metaById(n.campaign)!.title}</Link> · {n.left} needed</div>
                  </div>
                  <button className="btn ghost sm" onClick={() => setPick({ campaign: n.campaign, item: n.item })}>Send</button>
                </div>
              ))}
            </div>
          )}
          <Link href="/depot" className="note x">For charities: the depot screen →</Link>
        </aside>
      </div>
    </>
  );
}
