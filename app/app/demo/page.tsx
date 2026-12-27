"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { refreshChain } from "@/lib/useChain";
import { TxLink } from "@/components/Bits";
import { BadgeIcon } from "@/components/BadgeIcons";
import { SignerIcon } from "@/components/SignerIcons";
import Stamp, { type StampData } from "@/components/Stamp";
import { Glyph } from "@/components/Glyph";

const STEPS = [
  { key: "campaign", title: "A disaster hits", who: "Campaign agent", body: "An organiser types one sentence. The agent drafts the campaign and opens it on Solana with three signers and the AI Auditor." },
  { key: "donate", title: "People give", who: "Donors", body: "Three donors give. Each gift lands in a vault owned by the program, not by any person, and writes a public receipt." },
  { key: "invoices", title: "Suppliers send invoices", who: "Organiser", body: "One fair invoice for food parcels handed to each family, one with tents priced well above market." },
  { key: "audit", title: "The AI Auditor checks", who: "AI Auditor", body: "Prices are compared with fair-market ranges. Suspicious invoices are held: now every signer must agree." },
  { key: "sign", title: "Humans decide", who: "Signers", body: "One veto stops the tents. Two approvals pay the food supplier in the same transaction." },
  { key: "impact", title: "Donors see the result", who: "Donor", body: "The donor sees which food parcels their money bought, what was stopped, and claims a soulbound badge." },
] as const;

const SAVE_KEY = "whitedon-demo-progress";
type Result = { text: string; txs: string[]; link?: string } | { error: string };

const Gold = ({ id }: { id: string }) => (
  <defs>
    <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stopColor="#fbe3b8" />
      <stop offset="0.5" stopColor="#eab06a" />
      <stop offset="1" stopColor="#c2743a" />
    </linearGradient>
  </defs>
);

/** Gold orb icon for each step. */
function StepIcon({ k }: { k: string }) {
  if (k === "donate") return <BadgeIcon cat={0} />;
  if (k === "invoices") return <SignerIcon i={1} size={58} />;
  if (k === "sign") return <SignerIcon i={2} size={58} />;
  if (k === "impact") return <BadgeIcon cat={5} />;
  const g = `st-${k}`;
  const f = `url(#${g})`;
  return (
    <svg viewBox="0 0 64 64" className="badge-icon" aria-hidden>
      <Gold id={g} />
      {k === "campaign" && (
        <g fill={f}>
          {/* spark + megaphone: one sentence becomes a campaign */}
          <path d="M10 28h8l22-12v32L18 36h-8a3 3 0 0 1-3-3v-2a3 3 0 0 1 3-3Z" />
          <path d="M18 38l4 14h6l-3-12Z" />
          <path d="M48 20l3-6M50 32h7M48 44l3 6" stroke={f} strokeWidth="3.2" strokeLinecap="round" />
        </g>
      )}
      {k === "audit" && (
        <g fill={f} fillRule="evenodd">
          {/* shield with an eye */}
          <path d="M32 5 9 13v15c0 14 9.8 26.4 23 31 13.2-4.6 23-17 23-31V13Z M32 23c-8 0-13 8-13 8s5 8 13 8 13-8 13-8-5-8-13-8Zm0 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z" />
        </g>
      )}
    </svg>
  );
}

/** What each step looks like once it ran (amounts match lib/demo.ts). */
function StepVisual({ k, r }: { k: string; r: Exclude<Result, { error: string }> }) {
  if (k === "campaign") {
    const title = r.text.match(/"(.+?)"/)?.[1] ?? "Flash flood relief in Fernoska";
    return (
      <div className="dv dv-campaign">
        <span className="cine-badge urgent">● Urgent</span>
        <b><Glyph name="pin" size={14} /> {title}</b>
        <span>Goal $20,000 · 3 signers · AI Auditor attached</span>
        <div className="cine-bar"><i style={{ width: "4%" }} /></div>
      </div>
    );
  }
  if (k === "donate") {
    return (
      <div className="dv dv-flow">
        {["$5,000", "$2,500", "$1,500"].map((a, i) => (
          <span key={a} className="dv-receipt" style={{ animationDelay: `${i * 0.25}s` }}><Glyph name="receipt" size={14} /> {a}<small>receipt #{i + 1}</small></span>
        ))}
        <span className="dv-arrow" />
        <span className="dv-vault"><Glyph name="lock" size={18} /><b>$9,000</b><small>in the vault</small></span>
      </div>
    );
  }
  if (k === "invoices") {
    return (
      <div className="dv dv-invoices">
        <div className="dv-inv"><b>30 × Food parcel (family, 1 week)</b><span>$45 each · $1,350</span></div>
        <div className="dv-inv warn"><b>40 × Family tent</b><span>$320 each · $12,800</span><em>+45% vs market</em></div>
      </div>
    );
  }
  if (k === "audit") {
    const held = r.text.match(/risk (\d+)\/100/)?.[1] ?? "70";
    return (
      <div className="dv dv-invoices">
        <div className="dv-inv ok"><b>Food parcels</b><span className="dv-score">Risk 5/100</span><em>Fair · 2 of 3 signers</em></div>
        <div className="dv-inv bad"><b>Family tents</b><span className="dv-score">Risk {held}/100</span><em>HELD · all 3 signers</em></div>
      </div>
    );
  }
  if (k === "sign") {
    return (
      <div className="dv dv-stamps">
        <span className="mini-stamp veto">VETOED<small>$12,800 stays in the vault</small></span>
        <span className="mini-stamp paid">PAID<small>$1,350 to the food supplier</small></span>
      </div>
    );
  }
  return (
    <div className="dv dv-impact">
      <span className="borb small"><BadgeIcon cat={0} /></span>
      <div>
        <b>Helping Hand badge minted</b>
        <span>Soulbound, claimed with the donor&apos;s own receipt</span>
        {r.link && <a className="btn gold sm" href={r.link} target="_blank" rel="noreferrer">See where the money went ↗</a>}
      </div>
    </div>
  );
}

export default function Demo() {
  const [results, setResults] = useState<Record<string, Result>>({});
  const [running, setRunning] = useState<string | null>(null);
  const [auto, setAuto] = useState(false);
  const [stamp, setStamp] = useState<StampData>(null);
  const clearStamp = useCallback(() => setStamp(null), []);
  const stop = useRef(false);
  const [ready, setReady] = useState(false);

  // Keep progress when the presenter opens another page and comes back.
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(SAVE_KEY) ?? "{}");
      if (saved && typeof saved === "object") setResults(saved);
    } catch {}
    setReady(true);
  }, []);
  useEffect(() => {
    if (ready) localStorage.setItem(SAVE_KEY, JSON.stringify(results));
  }, [results, ready]);

  // Keep the active step centred on the projector.
  useEffect(() => {
    if (!running) return;
    document.querySelector(".demo-step.running")?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [running]);

  async function run(step: string) {
    setRunning(step);
    try {
      const r = await fetch("/api/demo", { method: "POST", body: JSON.stringify({ step }) });
      const j = await r.json();
      const res: Result = r.ok ? j : { error: j.error };
      setResults((m) => ({ ...m, [step]: res }));
      if (r.ok && step === "sign") setStamp({ kind: "veto", amount: "$12,800", line: "40 × Family tent (4-person) @ $320", sig: j.txs?.[0] });
      refreshChain();
      return r.ok;
    } finally {
      setRunning(null);
    }
  }
  async function playAll() {
    setAuto(true);
    stop.current = false;
    for (const s of STEPS) {
      if (stop.current) break;
      if (results[s.key] && !("error" in results[s.key])) continue;
      const ok = await run(s.key);
      if (!ok) break;
      await new Promise((r) => setTimeout(r, s.key === "sign" ? 5000 : 3500));
    }
    setAuto(false);
  }
  async function reset() {
    stop.current = true;
    await fetch("/api/demo", { method: "POST", body: JSON.stringify({ step: "reset" }) });
    setResults({});
    localStorage.removeItem(SAVE_KEY);
    refreshChain();
  }
  const done = (k: string) => !!results[k] && !("error" in results[k]);
  const doneCount = STEPS.filter((s) => done(s.key)).length;
  const nextKey = STEPS.find((s) => !done(s.key))?.key;
  const current = STEPS.findIndex((s) => s.key === (running ?? nextKey));

  return (
    <>
      <Stamp data={stamp} onDone={clearStamp} />
      <section className="badge-stage demo-stage">
        <div className="demo-head">
          <div>
            <h1>The whole story in <em>six</em> devnet transactions</h1>
            <div style={{ color: "#f3e3cc", fontSize: 13, marginTop: 6 }}>
              Demo mode plays every role with WhiteDon&apos;s own devnet keys, so it runs on the <b>legacy rules</b>. To see the new rules (independent signer, verified
              supplier, delivery witness, each in its own key), use the <Link href="/sandbox" style={{ color: "#f3c98a", textDecoration: "underline" }}>role sandbox</Link>.
            </div>
          </div>
          <div className="demo-controls">
            <button className="btn gold" onClick={playAll} disabled={running !== null || auto || doneCount === STEPS.length}>
              {auto ? "Playing…" : <><Glyph name="play" size={13} /> {doneCount ? "Continue" : "Play all"}</>}
            </button>
            <button className="btn outline" onClick={reset} disabled={running !== null}>Reset</button>
          </div>
        </div>
        <div className="demo-progress">
          <span className="demo-count">
            {doneCount === STEPS.length ? "Complete" : <>Step <b>{Math.max(1, current + 1)}</b> of 6</>}
          </span>
          <div className="demo-bar"><i style={{ width: `${(doneCount / STEPS.length) * 100}%` }} /></div>
          <div className="demo-dots">
            {STEPS.map((s, i) => (
              <span key={s.key} className={done(s.key) ? "on" : i === current ? "cur" : ""} title={s.title} />
            ))}
          </div>
        </div>

        <ol className="demo-line">
          {STEPS.map((s, i) => {
            const r = results[s.key];
            const state = done(s.key) ? "done" : running === s.key ? "running" : s.key === nextKey ? "next" : "todo";
            return (
              <li key={s.key} className={`demo-step ${state}`}>
                <span className="demo-orb">
                  <StepIcon k={s.key} />
                  <span className="demo-num">{done(s.key) ? "✓" : i + 1}</span>
                </span>
                <div className="demo-body">
                  <div className="row between wrap" style={{ gap: 12 }}>
                    <div>
                      <span className="demo-who">{s.who}</span>
                      <h2>{s.title}</h2>
                    </div>
                    {!done(s.key) && (
                      <button className="btn gold sm" disabled={running !== null || auto || s.key !== nextKey} onClick={() => run(s.key)}>
                        {running === s.key ? "Sending to Solana…" : "Run step →"}
                      </button>
                    )}
                  </div>
                  <p>{s.body}</p>
                  {running === s.key && <div className="demo-sending"><span /><span /><span /> Writing to the chain</div>}
                  {r && ("error" in r ? (
                    <div className="verdict hold">{r.error}</div>
                  ) : (
                    <>
                      <StepVisual k={s.key} r={r} />
                      <div className="demo-proof">
                        <span>{r.text}</span>
                        <span className="row wrap" style={{ gap: 12 }}>
                          {r.txs.map((t, k) => <TxLink key={t} sig={t} label={`Explorer tx ${k + 1}`} />)}
                          {r.link && <a className="x" href={r.link} target="_blank" rel="noreferrer">Open page ↗</a>}
                        </span>
                      </div>
                    </>
                  ))}
                </div>
              </li>
            );
          })}
        </ol>
      </section>
    </>
  );
}
