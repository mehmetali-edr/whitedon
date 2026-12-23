"use client";
// "Your gift was spent": every invoice paid from a campaign this wallet gave to, after the gift,
// with the wallet's pro-rata share, the delivery-photo proof and the payout. Read by wallet address
// (no sign-in); "seen" is kept in this browser; optional browser notifications (free, no server).
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { explorer, usd, type ChainState } from "@/lib/chain";
import { useEvidence } from "@/lib/useEvidence";
import { ago, campaignName } from "./Bits";
import { Glyph } from "./Glyph";

const SEEN = (w: string) => "whitedon-seen-" + w;

export function spentFeed(state: ChainState, wallet: string) {
  const mine = state.donations.filter((d) => d.donor === wallet);
  const items: { key: string; invoice: ChainState["invoices"][number]; share: number; campaign: number; time: number }[] = [];
  for (const inv of state.invoices) {
    if (inv.status !== "paid") continue;
    const c = state.campaigns.find((x) => x.id === inv.campaign);
    if (!c || c.raised <= 0) continue;
    // Money in a vault is pooled: a gift helps pay every invoice posted after it.
    const gifts = mine.filter((d) => d.campaign === inv.campaign && d.time <= inv.time + 60);
    const given = gifts.reduce((s, d) => s + d.amount, 0);
    if (!given) continue;
    items.push({ key: inv.pda, invoice: inv, share: (inv.amount * given) / c.raised, campaign: inv.campaign, time: inv.fast?.at ?? inv.time });
  }
  return items.sort((a, b) => b.time - a.time);
}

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
    new Notification("Your gift was spent", { body: `${usd(f.share, 2)} of your gift paid for: ${f.invoice.description} (${campaignName(f.campaign)})`, icon: "/icon.png" });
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
      {open && feed.length === 0 && <div className="note">Nothing paid yet from the campaigns you gave to. When a supplier is paid, it shows up here with your share.</div>}
      {open && feed.slice(0, 12).map((f) => {
        const photos = (evidence ?? []).filter((e) => e.invoice === f.invoice.pda && e.kind === "delivery" && !e.withdrawn);
        return (
          <div className="li" key={f.key} style={{ background: f.time > seen ? "color-mix(in srgb, var(--brand) 7%, transparent)" : undefined }}>
            <div>
              <b>{usd(f.share, 2)}</b> of your gift paid for <b>{f.invoice.description}</b>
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
