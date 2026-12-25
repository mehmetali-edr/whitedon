"use client";
// The "Demo · test money" pill in the header of every page; it opens one sentence and a link to /about.
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

export const DEMO_NOTE = "Demo on Solana devnet: test money, sample campaigns and fictional organizations.";

export default function DemoPill() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    // a click or keyboard focus outside closes it; Escape closes it and goes back to the pill
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); btn.current?.focus(); } };
    document.addEventListener("mousedown", away);
    document.addEventListener("focusin", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("focusin", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <div className="wallet-menu-wrap" ref={box}>
      <button ref={btn} type="button" className="demo-pill" aria-label="Demo, test money. What this means" aria-expanded={open} aria-controls="demo-note" onClick={() => setOpen(!open)}>
        <span className="demo-dot" aria-hidden />
        <span>Demo <i>·</i> <span>test money</span></span>
      </button>
      {open && (
        <div id="demo-note" className="wallet-menu card demo-pop" role="region" aria-label="About this demo">
          <span>{DEMO_NOTE}</span>
          <Link className="x" href="/about" onClick={() => setOpen(false)}>About this demo →</Link>
        </div>
      )}
    </div>
  );
}
