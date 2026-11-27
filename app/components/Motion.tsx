"use client";
// Small motion pieces: animated aurora background, count-up numbers and a
// live on-chain ticker. All of them respect prefers-reduced-motion via CSS.
import { useEffect, useRef, useState } from "react";
import { usd, short } from "@/lib/chain";
import { useChain } from "@/lib/useChain";
import { campaignName } from "./Bits";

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
  return <>{format(shown)}</>;
}

export const money = (n: number) => usd(Math.round(n));

/** Endless strip of the latest on-chain events. */
export function LiveTicker() {
  const { state } = useChain();
  if (!state) return <div className="ticker skeleton" />;
  const items = [
    ...state.donations.slice(0, 8).map((d) => ({ t: d.time, k: "in", text: `${usd(d.amount)} ${d.kind === "zakat" ? "zakat " : ""}to ${campaignName(d.campaign)}`, who: short(d.donor) })),
    ...state.invoices.filter((i) => i.status !== "pending").slice(0, 6).map((i) => ({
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
