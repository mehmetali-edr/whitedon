"use client";
import { useEffect, useRef, useState } from "react";
import { refreshChain } from "@/lib/useChain";
import { TxLink } from "@/components/Bits";

const STEPS = [
  { key: "campaign", title: "A disaster hits", who: "Campaign agent", body: "An organiser types one sentence. The agent drafts the campaign and opens it on Solana with three signers and the AI Auditor." },
  { key: "donate", title: "People give", who: "Donors", body: "Three donors give. Each gift lands in a vault owned by the program, not by any person, and writes a public receipt." },
  { key: "invoices", title: "Suppliers send invoices", who: "Organiser", body: "One fair invoice for hot meals, one with tents priced well above market." },
  { key: "audit", title: "The AI Auditor checks", who: "AI Auditor", body: "Prices are compared with fair-market ranges. Suspicious invoices are held: now every signer must agree." },
  { key: "sign", title: "Humans decide", who: "Signers", body: "One veto stops the tents. Two approvals pay the meal supplier in the same transaction." },
  { key: "impact", title: "Donors see the result", who: "Donor", body: "The donor sees which meals their money bought, what was stopped, and claims a soulbound badge." },
] as const;

const SAVE_KEY = "whitedon-demo-progress";

type Result = { text: string; txs: string[]; link?: string } | { error: string };

export default function Demo() {
  const [results, setResults] = useState<Record<string, Result>>({});
  const [running, setRunning] = useState<string | null>(null);
  const [auto, setAuto] = useState(false);
  const stop = useRef(false);
  const [ready, setReady] = useState(false);

  // Keep progress when the presenter opens another page and comes back.
  // Only "Reset" clears it. Saving waits until the saved copy was loaded.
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

  async function run(step: string) {
    setRunning(step);
    try {
      const r = await fetch("/api/demo", { method: "POST", body: JSON.stringify({ step }) });
      const j = await r.json();
      const res: Result = r.ok ? j : { error: j.error };
      setResults((m) => ({ ...m, [step]: res }));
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
      await new Promise((r) => setTimeout(r, 3500));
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
  const done = (k: string) => results[k] && !("error" in results[k]);
  const nextKey = STEPS.find((s) => !done(s.key))?.key;

  return (
    <>
      <div className="section-title" style={{ marginTop: 12 }}>
        <div>
          <span className="eyebrow">Demo mode</span>
          <h1 style={{ fontSize: 30 }}>The whole story in six real transactions</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 680 }}>
            Every step below sends real transactions to Solana devnet. Open the explorer links, or the pages they mention, to check each one yourself.
          </p>
        </div>
        <div className="row">
          <button className="btn" onClick={playAll} disabled={running !== null || auto}>{auto ? "Playing…" : "▶ Play all"}</button>
          <button className="btn ghost" onClick={reset} disabled={running !== null}>Reset</button>
        </div>
      </div>

      <div className="timeline">
        {STEPS.map((s, i) => {
          const r = results[s.key];
          const state = done(s.key) ? "done" : running === s.key ? "running" : s.key === nextKey ? "next" : "todo";
          return (
            <div key={s.key} className={`card pad step ${state}`}>
              <div className="step-num">{done(s.key) ? "✓" : i + 1}</div>
              <div className="grid" style={{ gap: 6 }}>
                <div className="row between wrap">
                  <div><span className="eyebrow">{s.who}</span><h3 style={{ fontSize: 18 }}>{s.title}</h3></div>
                  {!done(s.key) && (
                    <button className="btn sm" disabled={running !== null || auto || s.key !== nextKey} onClick={() => run(s.key)}>
                      {running === s.key ? "Sending…" : "Run step"}
                    </button>
                  )}
                </div>
                <div className="muted">{s.body}</div>
                {r && ("error" in r ? (
                  <div className="verdict hold">{r.error}</div>
                ) : (
                  <div className="verdict fair">
                    {r.text}
                    <div className="row wrap" style={{ marginTop: 6, gap: 10 }}>
                      {r.txs.map((t, k) => <TxLink key={t} sig={t} label={`tx ${k + 1}`} />)}
                      {r.link && <a className="x" href={r.link} target="_blank" rel="noreferrer">Open page ↗</a>}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
