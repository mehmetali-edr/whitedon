"use client";
// Small motion pieces: animated aurora background, count-up numbers and a
// live on-chain ticker. All of them respect prefers-reduced-motion via CSS.
import { KIND_LABEL } from "@/lib/faith";
import { useEffect, useRef, useState } from "react";
import { usd, short } from "@/lib/chain";
import { useChain } from "@/lib/useChain";
import { isPublicId } from "@/lib/publicTotals";
import { campaignName } from "./Bits";
import { QUIET_NAME, hidden, useQuiet } from "@/lib/quiet";

export function Aurora() {
  return (
    <div className="aurora" aria-hidden>
      <span className="blob b1" />
      <span className="blob b2" />
      <span className="blob b3" />
      <span className="grain" />
    </div>
  );
}

/** Closing piece at the bottom of the sidebar: the promise in one line + the money path. */
export function Manifesto({ className = "manifesto" }: { className?: string } = {}) {
  return (
    <div className={className}>
      <p className="m-quote">
        Kindness deserves <em>proof</em>, not promises.
      </p>
      <svg className="m-heart" viewBox="0 0 220 120" aria-hidden>
        <defs>
          <linearGradient id="mh-gold" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#f3c98a" stopOpacity="0" />
            <stop offset="0.35" stopColor="#f3c98a" />
            <stop offset="1" stopColor="#e8a560" />
          </linearGradient>
        </defs>
        <path className="m-heart-line" d="M0 104 C 50 100 84 98 112 92 C 120 90 126 84 124 76 C 98 60 84 44 92 30 C 100 16 118 18 126 32 C 134 18 152 16 160 30 C 168 44 154 60 128 76 C 126 84 132 90 140 92 C 170 98 196 96 220 80" fill="none" stroke="url(#mh-gold)" strokeWidth="2.2" strokeLinecap="round" />
        <circle cx="126" cy="30" r="2.4" fill="#fff4dc" className="m-heart-spark" />
      </svg>
    </div>
  );
}

/** Third column on wide screens: the latest on-chain events as a timeline. */
export function ActivityFeed({ publicOnly = false }: { publicOnly?: boolean } = {}) {
  const { state } = useChain();
  const quiet = useQuiet();
  // re-render every second so "12s ago" keeps ticking
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now() / 1000), 15000);
    return () => clearInterval(id);
  }, []);
  // remember which events were already on screen, to flash the new ones
  const seen = useRef<Set<string> | null>(null);
  const items = state
    ? [
        ...state.donations.filter((d) => !publicOnly || isPublicId(d.campaign)).slice(0, 14).map((d) => { const q = hidden(quiet, d); const amt = q ? "A" : usd(d.amount); return { id: d.pda, t: d.time, k: d.kindId > 0 ? "zakat" : "in", title: d.kindId > 0 ? `${amt} ${(KIND_LABEL[d.kindId]?.en ?? "faith gift").toLowerCase()}` : q ? "A gift" : `${amt} donated`, sub: campaignName(d.campaign), who: q ? QUIET_NAME : short(d.donor) }; }),
        ...state.invoices.filter((i) => !publicOnly || isPublicId(i.campaign)).slice(0, 10).map((i) => ({
          id: i.pda + i.status + i.approvals.length,
          t: i.time,
          k: i.status === "paid" ? "paid" : i.status === "vetoed" ? "veto" : i.aiHeld ? "held" : "pending",
          title: i.status === "paid" ? `${usd(i.amount)} paid` : i.status === "vetoed" ? `${usd(i.amount)} vetoed` : i.aiHeld ? `Held by AI · risk ${i.aiScore}` : "Invoice submitted",
          sub: i.description,
          who: campaignName(i.campaign),
        })),
      ]
        .sort((a, b) => b.t - a.t)
        .slice(0, 16)
    : [];
  const fresh = new Set(seen.current ? items.filter((it) => !seen.current!.has(it.id)).map((it) => it.id) : []);
  useEffect(() => {
    if (state) seen.current = new Set(items.map((it) => it.id));
  });

  const row = (copy: number) =>
    items.map((it) => (
      <div className={`act ${it.k} ${fresh.has(it.id) && copy === 0 ? "fresh" : ""}`} key={`${copy}-${it.id}`}>
        <i />
        <div style={{ minWidth: 0 }}>
          <div className="row between" style={{ gap: 8 }}>
            <span className="act-title" translate="no">{it.title}</span>
            <span className="act-time" translate="no">{ago(it.t, now)}</span>
          </div>
          <div className="act-sub">{it.sub}</div>
          <div className="act-who">{it.who}</div>
        </div>
      </div>
    ));

  return (
    <aside className="card activity">
      <div className="row between" style={{ marginBottom: 6 }}>
        <b>Live activity</b>
        <span className="chip ok" translate="no"><span className="pulse" /> on chain</span>
      </div>
      {!state && [0, 1, 2, 3, 4].map((i) => <div key={i} className="act skeleton-line" />)}
      {state && (
        <div className="act-window">
          {/* two copies scroll upward forever; hover pauses */}
          <div className="act-track" style={{ animationDuration: `${Math.max(40, items.length * 6)}s` }}>
            {row(0)}
            {row(1)}
          </div>
        </div>
      )}
    </aside>
  );
}

function ago(t: number, now: number) {
  const s = Math.max(1, Math.floor(now - t));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

/** Animates from the previous value to `value` with an ease-out curve. */
export function CountUp({ value, format = (n: number) => n.toLocaleString("en-US") }: { value: number; format?: (n: number) => string }) {
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const start = performance.now();
    const a = from.current;
    const dur = 1100;
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - start) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      setShown(a + (value - a) * e);
      if (k < 1) raf = requestAnimationFrame(tick);
      else from.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  // translate="no": a page translator would freeze a copy of a mid-animation
  // frame (e.g. a negative or partial number) while React keeps counting.
  return <span translate="no">{format(Math.max(0, shown))}</span>;
}

export const money = (n: number) => usd(Math.round(n));

/** Endless strip of the latest on-chain events. */
export function LiveTicker({ publicOnly = false }: { publicOnly?: boolean } = {}) {
  const { state } = useChain();
  const quiet = useQuiet();
  if (!state) return <div className="ticker skeleton" />;
  const shown = (id: number) => !publicOnly || isPublicId(id);
  const items = [
    ...state.donations.filter((d) => shown(d.campaign)).slice(0, 8).map((d) => ({ t: d.time, k: "in", text: `${hidden(quiet, d) ? "A" : usd(d.amount)} ${d.kindId > 0 ? (KIND_LABEL[d.kindId]?.en ?? "").toLowerCase() + " " : hidden(quiet, d) ? "gift " : ""}to ${campaignName(d.campaign)}`, who: hidden(quiet, d) ? QUIET_NAME : short(d.donor) })),
    ...state.invoices.filter((i) => i.status !== "pending" && shown(i.campaign)).slice(0, 6).map((i) => ({
      t: i.time,
      k: i.status === "paid" ? "paid" : "veto",
      text: i.status === "paid" ? `Paid ${usd(i.amount)} · ${i.description}` : `Vetoed ${usd(i.amount)} · ${i.description}`,
      who: campaignName(i.campaign),
    })),
  ].sort((a, b) => b.t - a.t);
  const row = items.map((it, n) => (
    <span className={`tick ${it.k}`} key={n}>
      <i />
      {it.text}
      <em>{it.who}</em>
    </span>
  ));
  return (
    <div className="ticker" aria-label="Latest on-chain activity">
      <span className="ticker-label"><span className="pulse" /> Live on Solana</span>
      <div className="ticker-track">
        <div className="ticker-run">{row}{row}</div>
      </div>
    </div>
  );
}
