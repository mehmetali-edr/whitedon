"use client";
// "Your gift was spent": every invoice paid from a campaign this wallet gave to, after the gift,
// with the wallet's estimated share (by fund), the delivery-photo proof and the payout. Read by wallet address
// (no sign-in); "seen" is kept in this browser; optional browser notifications (free, no server).
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { explorer, usd, type ChainState } from "@/lib/chain";
import { spentFeed } from "@/lib/fundAccounting";
import { useEvidence } from "@/lib/useEvidence";
import { ago, campaignName } from "./Bits";
import { Glyph } from "./Glyph";

const SEEN = (w: string) => "whitedon-seen-" + w;

// one fund calculation for every screen: zakat only shares in payouts the zakat ledger paid (lib/fundAccounting)
export { spentFeed };

export default function SpentBell({ state, wallet }: { state: ChainState; wallet: string }) {
  const evidence = useEvidence();
  const feed = useMemo(() => spentFeed(state, wallet), [state, wallet]);
  const [seen, setSeen] = useState<number>(0);
  const [open, setOpen] = useState(false);
  const [perm, setPerm] = useState<string>("default");
  useEffect(() => {
    setSeen(Number(localStorage.getItem(SEEN(wallet)) ?? 0));
    if (typeof Notification !== "undefined") setPerm(Notification.permission);
  }, [wallet]);
  const unread = feed.filter((f) => f.time > seen);

  // While this page is open, new payouts also pop up as a browser notification (if allowed).
  useEffect(() => {
    if (perm !== "granted" || !unread.length) return;
    const last = Number(sessionStorage.getItem("whitedon-notified-" + wallet) ?? 0);
    const fresh = unread.filter((f) => f.time > last);
    if (!fresh.length) return;
    const f = fresh[0];
    new Notification("Your gift was spent", { body: `About ${usd(f.share, 2)} of your ${f.fund === "zakat" ? "zakat" : "gift"} paid for: ${f.invoice.description} (${campaignName(f.campaign)})`, icon: "/icon.png" });
    sessionStorage.setItem("whitedon-notified-" + wallet, String(fresh[0].time));
  }, [perm, unread, wallet]);

  const markSeen = () => {
    const t = feed[0]?.time ?? 0;
    localStorage.setItem(SEEN(wallet), String(t));
    setSeen(t);
  };

  return (
    <section className="card pad grid" style={{ gap: 10, marginTop: 16 }}>
      <div className="row between wrap" style={{ gap: 8 }}>
        <button className="linkish row" style={{ gap: 8 }} onClick={() => { setOpen(!open); if (!open) markSeen(); }} aria-expanded={open}>
          <span className="bell" aria-hidden><Glyph name="bell" size={18} /></span>
          <b>Your gift was spent</b>
          {unread.length > 0 && <span className="chip brand">{unread.length} new</span>}
          <span className="note">{feed.length} payout{feed.length === 1 ? "" : "s"} from campaigns you gave to · {open ? "hide" : "show"}</span>
        </button>
        {typeof Notification !== "undefined" && perm !== "granted" && (
          <button className="btn ghost sm" disabled={perm === "denied"} onClick={async () => setPerm(await Notification.requestPermission())}>
            {perm === "denied" ? "Browser notifications blocked" : "Notify me in this browser"}
          </button>
        )}
      </div>
      {open && feed.length === 0 && <div className="note">Nothing paid yet from the campaigns you gave to. When a supplier is paid, it shows up here with your estimated share. Zakat only shares in invoices tagged for zakat recipients.</div>}
      {open && feed.slice(0, 12).map((f) => {
        const photos = (evidence ?? []).filter((e) => e.invoice === f.invoice.pda && e.kind === "delivery" && !e.withdrawn);
        return (
          <div className="li" key={f.key} style={{ background: f.time > seen ? "color-mix(in srgb, var(--brand) 7%, transparent)" : undefined }}>
            <div>
              <b>≈ {usd(f.share, 2)}</b> of your {f.fund === "zakat" ? "zakat" : f.fund === "both" ? "zakat and gifts" : "gift"} paid for <b>{f.invoice.description}</b>
              <div className="note">
                {campaignName(f.campaign)} · total {usd(f.invoice.amount, 2)} · {ago(f.time)}
                {f.invoice.fast ? " · paid fast, audited later" : ` · AI risk ${f.invoice.aiScore}/100`}
                {photos.length > 0 && <> · delivery photo {photos[0].anchorTx ? <a className="x" href={explorer("tx", photos[0].anchorTx)} target="_blank" rel="noreferrer">proof ↗</a> : "recorded"}</>}
                {" · "}<Link className="x" href={"/track/" + f.invoice.pda}>track →</Link>
                {" · "}<a className="x" href={explorer("address", f.invoice.pda)} target="_blank" rel="noreferrer">invoice ↗</a>
              </div>
            </div>
            <span className="chip ok">Paid</span>
          </div>
        );
      })}
    </section>
  );
}
