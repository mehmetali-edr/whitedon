"use client";
// Demo mode: one giver's zakat followed end to end on Solana devnet, under the new rules. Every role is
// a labelled test key and the money is test dollars. Demo campaigns are test campaigns: they never show
// in the public lists. One clear "Next" button moves the story on.
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { refreshChain } from "@/lib/useChain";
import { TxLink } from "@/components/Bits";
import { Glyph } from "@/components/Glyph";
import { useMetals } from "@/components/ZakatCalculator";
import { EMPTY_MANUAL, NISAB_METHODS, calcZakat, usdOf, type Basis } from "@/lib/zakatCalc";
import { stateOf } from "@/lib/metalPricing";
import { ASNAF } from "@/lib/zakat";

const RUN_KEY = "whitedon-zakat-demo-run";
type Res = { text: string; txs: string[]; code?: string; vault?: number; zakatIn?: number };
type Receipt = {
  zakat: number; vault: number; zakatSpent: number; donation?: string;
  food?: { pda: string; description: string; amount: number; status: string; asnaf?: number; approvedBy: number; receipts: number };
  tents?: { description: string; amount: number; status: string; held?: boolean };
};
const $ = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const asnafName = (n?: number) => (n ? `${ASNAF[n - 1]?.name} (${ASNAF[n - 1]?.en})` : "none");

const STEPS = [
  { key: "calc", who: "Giver", title: "Calculate your zakat", rule: "Nothing is chosen for you: you pick the nisab method", next: "Calculate" },
  { key: "pay", who: "Giver", title: "Pay it, marked as zakat", rule: "The money goes to the program's vault, not to anyone's wallet", next: "Pay the zakat (one signature)" },
  { key: "invoices", who: "Charity + AI Auditor", title: "Two invoices arrive", rule: "Verified supplier only · asnaf tag before any approval", next: "Post the two invoices" },
  { key: "decide", who: "Signers", title: "People decide", rule: "The independent signer must approve · one refusal stops a payment", next: "Let the signers decide" },
  { key: "deliver", who: "Delivery witness", title: "Delivery is confirmed", rule: "A verified witness confirms · the family gets a one-time code", next: "Confirm the delivery" },
  { key: "receipt", who: "Family, then giver", title: "Receipt and yearly statement", rule: "The family says “received” without a wallet or a name", next: "The family confirms: show my receipt" },
] as const;
type Key = (typeof STEPS)[number]["key"];
const GLYPH = { calc: "chart", pay: "lock", invoices: "receipt", decide: "pen", deliver: "box", receipt: "check" } as const;

export default function Demo() {
  const prices = useMetals({ demo: true }); // the demo may use labelled demo prices; personal screens never do
  const [run, setRun] = useState("");
  const [res, setRes] = useState<Partial<Record<Key, Res>>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [cash, setCash] = useState("");
  const [goldG, setGoldG] = useState("");
  const [debts, setDebts] = useState("");
  const [basis, setBasis] = useState<Basis | null>(null);
  const [calcDone, setCalcDone] = useState(false);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [cast, setCast] = useState<{ role: string; wallet: string }[]>([]);
  const [loaded, setLoaded] = useState(false);

  // each visitor has their own run; progress survives a reload or a visit to another page
  useEffect(() => {
    let id = localStorage.getItem(RUN_KEY);
    if (!id) { id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join(""); localStorage.setItem(RUN_KEY, id); }
    setRun(id);
    try {
      const saved = JSON.parse(localStorage.getItem(RUN_KEY + ":ui") ?? "{}");
      if (saved.res) setRes(saved.res);
      if (saved.calc) { setCash(saved.calc.cash ?? ""); setGoldG(saved.calc.goldG ?? ""); setDebts(saved.calc.debts ?? ""); setBasis(saved.calc.basis ?? null); setCalcDone(!!saved.calc.done); }
    } catch {}
    setLoaded(true);
  }, []);
  useEffect(() => {
    if (run && loaded) localStorage.setItem(RUN_KEY + ":ui", JSON.stringify({ res, calc: { cash, goldG, debts, basis, done: calcDone } }));
  }, [run, loaded, res, cash, goldG, debts, basis, calcDone]);
  useEffect(() => {
    if (!run) return;
    fetch(`/api/zakat-demo?run=${run}`).then((r) => r.json()).then((j) => { setCast(j.cast ?? []); if (j.receipt) setReceipt(j.receipt); }).catch(() => {});
  }, [run, res.receipt, res.decide]);

  const calc = useMemo(() => {
    if (!prices || !basis) return null;
    return calcZakat({ manual: { ...EMPTY_MANUAL, cash: Number(cash) || 0, goldG: Number(goldG) || 0, debts: Number(debts) || 0 }, goldUsdPerG: prices.gold.usdPerGram ?? 0, silverUsdPerG: prices.silver.usdPerGram ?? 0, basis, walletsReal: 0, walletsTest: 0, connectedTest: 0, includeTest: false, goldState: stateOf(prices.gold), silverState: stateOf(prices.silver) });
  }, [prices, basis, cash, goldG, debts]);
  const due = calc ? usdOf(calc.due) : 0;
  const pay = Math.min(5000, due);

  const doneKey = (k: Key) => (k === "calc" ? calcDone : !!res[k]);
  const current = STEPS.find((s) => !doneKey(s.key))?.key ?? null;
  const idx = current ? STEPS.findIndex((s) => s.key === current) : STEPS.length;

  async function call(step: string, body: object = {}) {
    const r = await fetch("/api/zakat-demo", { method: "POST", body: JSON.stringify({ run, step, ...body }) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error ?? "Something went wrong.");
    return j as Res;
  }
  async function next() {
    if (!current) return;
    setErr("");
    if (current === "calc") {
      if (!basis) return setErr("Choose a nisab method first. WhiteDon does not choose it for you.");
      if (!calc?.above) return setErr("Below the nisab no zakat is due. Type a larger test amount, or press “Fill sample numbers”.");
      setCalcDone(true);
      return;
    }
    setBusy(true);
    try {
      if (current === "pay") {
        // the test charity's campaign is opened first (once), then the giver pays into it
        const open = await call("open").catch((e: Error) => { if (/already ran/.test(e.message)) return null; throw e; });
        const p = await call("pay", { zakat: pay });
        setRes((m) => ({ ...m, pay: { ...p, text: (open ? open.text + " " : "") + p.text, txs: [...(open?.txs ?? []), ...p.txs] } }));
      } else {
        const r = await call(current);
        setRes((m) => ({ ...m, [current]: r }));
      }
      refreshChain();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function restart() {
    localStorage.removeItem(RUN_KEY);
    localStorage.removeItem(RUN_KEY + ":ui");
    location.reload();
  }
  useEffect(() => {
    if (current && current !== "calc") document.querySelector(".zd-step.cur")?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [current]);

  const step = current ? STEPS[idx] : null;

  return (
    <section className="badge-stage demo-stage">
      <div className="demo-head">
        <div>
          <h1>Follow one zakat, <em>from calculation to receipt</em></h1>
          <div style={{ color: "#f3e3cc", fontSize: 14, marginTop: 6, maxWidth: 720 }}>
            Every step is a real Solana devnet transaction under the new rules. The roles (a charity, three signers, a supplier, a delivery witness and
            you, the giver) are labelled test keys, the money is test dollars, and this demo campaign never appears in the public lists.
          </div>
        </div>
        <div className="demo-controls">
          <button className="btn outline" onClick={restart} disabled={busy}>Start again</button>
        </div>
      </div>
      <div className="demo-progress">
        <span className="demo-count">{step ? <>Step <b>{idx + 1}</b> of {STEPS.length}</> : "Complete"}</span>
        <div className="demo-bar"><i style={{ width: `${(idx / STEPS.length) * 100}%` }} /></div>
        <div className="demo-dots">{STEPS.map((s, i) => <span key={s.key} className={doneKey(s.key) ? "on" : i === idx ? "cur" : ""} title={s.title} />)}</div>
      </div>

      <div className="zd-next zd-panel" role="status" style={{ display: "grid", gap: 10, margin: "14px 0" }}>
        {step ? (
          <>
            <div><b>Next: {step.title}</b> <span className="muted">· {step.who}</span></div>
            <div className="row wrap" style={{ gap: 10, alignItems: "center" }}>
              <button className="btn gold" onClick={next} disabled={busy || !run}>{busy ? "Writing to Solana…" : step.next + " →"}</button>
              {busy && <span className="note">This takes about 10 to 30 seconds.</span>}
            </div>
          </>
        ) : (
          <div className="row wrap" style={{ gap: 10, alignItems: "center" }}>
            <b>Done: your zakat went from your wallet to a family, with proof at every step.</b>
            <a className="btn gold sm" href="#zd-statement">See my statement ↓</a>
            <Link className="btn outline sm" href="/zakat/calculator">Calculate my real zakat →</Link>
          </div>
        )}
        {err && <div className="verdict hold">{err}</div>}
      </div>

      <ol className="demo-line">
        {STEPS.map((s, i) => {
          const done = doneKey(s.key);
          const cur = s.key === current;
          const r = s.key === "calc" ? undefined : res[s.key];
          return (
            <li key={s.key} className={`demo-step zd-step ${done ? "done" : cur ? "next cur" : "todo"}`}>
              <span className="demo-orb"><span className="zd-glyph"><Glyph name={GLYPH[s.key]} size={40} /></span><span className="demo-num">{done ? "✓" : i + 1}</span></span>
              <div className="demo-body">
                <span className="demo-who">{s.who}</span>
                <h2>{s.title}</h2>
                <div className="note" style={{ margin: "2px 0 8px" }}><Glyph name="lock" size={12} /> <b>Rule:</b> {s.rule}</div>

                {s.key === "calc" && (
                  <div className="zd-calc" style={{ display: "grid", gap: 10 }}>
                    <div className="row wrap" style={{ gap: 10 }}>
                      <label className="field">Cash and savings (test $)<input inputMode="decimal" value={cash} disabled={calcDone} onChange={(e) => setCash(e.target.value)} placeholder="0" /></label>
                      <label className="field">Gold (grams)<input inputMode="decimal" value={goldG} disabled={calcDone} onChange={(e) => setGoldG(e.target.value)} placeholder="0" /></label>
                      <label className="field">Debts due now (test $)<input inputMode="decimal" value={debts} disabled={calcDone} onChange={(e) => setDebts(e.target.value)} placeholder="0" /></label>
                    </div>
                    {!calcDone && <div><button className="btn ghost sm" onClick={() => { setCash("12000"); setGoldG(""); setDebts(""); }}>Fill sample numbers ($12,000 cash)</button></div>}
                    <fieldset style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: 6 }}>
                      <legend><b>Nisab method</b> <span className="note">Schools differ; ask your scholar. WhiteDon does not choose for you.</span></legend>
                      {NISAB_METHODS.map((m) => (
                        <label key={m.basis} className="row" style={{ gap: 8, alignItems: "center" }}>
                          <input type="radio" name="zd-basis" checked={basis === m.basis} disabled={calcDone} onChange={() => setBasis(m.basis)} />
                          <span>{m.label} <span className="note">· {m.source}</span></span>
                        </label>
                      ))}
                    </fieldset>
                    {calc && (
                      <div className={`verdict ${calc.above ? "ok" : "warn"}`}>
                        Net {$(usdOf(calc.net))} · nisab {$(usdOf(calc.nisab))} · {calc.above ? <>zakat due <b>{$(due)}</b> (2.5%)</> : "below the nisab, so no zakat is due"}
                        {calc.above && due > 5000 && <> · the demo pays {$(pay)} of it</>}
                      </div>
                    )}
                    {!prices && <div className="note">Loading gold and silver prices…</div>}
                  </div>
                )}

                {!r && cur && s.key === "pay" && <p>You pay <b>{$(pay)}</b> to a test charity&apos;s campaign for flood families. The transaction marks it as zakat, so it can only pay invoices tagged with a class of zakat recipients (asnaf).</p>}
                {!r && cur && s.key === "invoices" && <p>The charity posts 6 food parcels at $36, tagged Masakin (the needy), and 4 tents at $980 each. Both come from a supplier the registrar verified. The AI Auditor compares each price with the market.</p>}
                {!r && cur && s.key === "decide" && <p>Three signers. Two must approve, and one of the two must be the independent accountant. The community signer refuses the overpriced tents.</p>}
                {!r && cur && s.key === "deliver" && <p>A village headman, verified as a delivery witness, confirms the parcels arrived and gives a family a one-time code.</p>}
                {!r && cur && s.key === "receipt" && <p>The family types the code to say they received it. Then you see your receipt and your yearly statement.</p>}

                {cur && (
                  <div className="row wrap" style={{ gap: 10, alignItems: "center", marginTop: 12 }}>
                    <button className="btn gold" onClick={next} disabled={busy || !run}>{busy ? "Writing to Solana…" : s.next + " →"}</button>
                    {busy && <span className="note">This takes about 10 to 30 seconds.</span>}
                  </div>
                )}
                {cur && err && <div className="verdict hold" style={{ marginTop: 8 }}>{err}</div>}
                {r && (
                  <>
                    <Visual k={s.key} r={r} receipt={receipt} />
                    <div className="demo-proof">
                      <span>{r.text}</span>
                      <span className="row wrap" style={{ gap: 12 }}>{r.txs.map((t, k) => <TxLink key={t} sig={t} label={`Explorer tx ${k + 1}`} />)}</span>
                    </div>
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      {receipt && res.receipt && <Statement r={receipt} />}

      {cast.length > 0 && (
        <details className="zd-panel" style={{ marginTop: 14 }}>
          <summary><b>Who plays which role (test keys)</b></summary>
          <ul style={{ margin: "8px 0 0", paddingLeft: 18 }}>
            {cast.map((c) => <li key={c.role}>{c.role}: <a className="x mono" href={`https://explorer.solana.com/address/${c.wallet}?cluster=devnet`} target="_blank" rel="noreferrer">{c.wallet.slice(0, 4)}…{c.wallet.slice(-4)}</a></li>)}
          </ul>
          <div className="note" style={{ marginTop: 8 }}>To play a role yourself in your own browser wallet, use the <Link className="x" href="/sandbox">role sandbox</Link>.</div>
        </details>
      )}
    </section>
  );
}

function Visual({ k, r, receipt }: { k: Key; r: Res; receipt: Receipt | null }) {
  if (k === "pay")
    return (
      <div className="dv dv-flow">
        <span className="dv-receipt"><Glyph name="receipt" size={14} /> {$(r.zakatIn ?? 0)}<small>marked zakat</small></span>
        <span className="dv-arrow" />
        <span className="dv-vault"><Glyph name="lock" size={18} /><b>{$(r.vault ?? 0)}</b><small>in the program vault</small></span>
      </div>
    );
  if (k === "invoices") {
    const risk = r.text.match(/risk (\d+)\/100/)?.[1];
    return (
      <div className="dv dv-invoices">
        <div className="dv-inv ok"><b>6 × Food parcel</b><span>$36 each · $216</span><em>Tagged Masakin · fair price</em></div>
        <div className="dv-inv bad"><b>4 × Family tent</b><span>$980 each · $3,920</span><em>{risk ? `HELD by the AI Auditor · risk ${risk}/100` : "checked by the AI Auditor"}</em></div>
      </div>
    );
  }
  if (k === "decide")
    return (
      <div className="dv dv-stamps">
        <span className="mini-stamp veto">REFUSED<small>$3,920 stays in the vault</small></span>
        <span className="mini-stamp paid">PAID<small>$216 to the verified supplier</small></span>
      </div>
    );
  if (k === "deliver")
    return (
      <div className="dv dv-invoices">
        <div className="dv-inv ok"><b>Delivered: 6 food parcels</b><span>confirmed in the witness&apos;s own wallet</span><em>photo fingerprint on Solana</em></div>
        {r.code && <div className="dv-inv"><b>One-time code for the family</b><span className="mono">{r.code}</span><em>only its fingerprint is on chain</em></div>}
      </div>
    );
  if (k === "receipt")
    return (
      <div className="dv dv-invoices">
        <div className="dv-inv ok"><b>“Received”</b><span>the family confirmed with the code</span><em>{receipt?.food ? `${receipt.food.receipts} confirmation${receipt.food.receipts === 1 ? "" : "s"} on Solana` : "on Solana"}</em></div>
      </div>
    );
  return null;
}

function Statement({ r }: { r: Receipt }) {
  return (
    <div id="zd-statement" className="zd-panel" style={{ marginTop: 16, display: "grid", gap: 10 }}>
      <h2 style={{ fontSize: 22 }}><Glyph name="receipt" size={18} /> DEMO · My zakat statement {new Date().getFullYear()}</h2>
      <div className="note">Test dollars on Solana devnet. Your real statement is under <Link className="x" href="/zakat/wallet">Pay my zakat</Link>, signed in with your own wallet.</div>
      <table>
        <tbody>
          <tr><td>Zakat paid</td><td><b>{$(r.zakat)}</b> to “Zakat demo: food for flood families”</td></tr>
          <tr><td>Spent from it</td><td>{$(r.zakatSpent)}: {r.food?.description} · tagged {asnafName(r.food?.asnaf)} · {r.food?.approvedBy} approvals incl. the independent signer · paid to the verified supplier</td></tr>
          <tr><td>Refused</td><td>{r.tents?.description}: {$(r.tents?.amount ?? 0)}, never paid</td></tr>
          <tr><td>Delivery</td><td>Confirmed by a verified witness; {r.food?.receipts ?? 0} family confirmed with a one-time code</td></tr>
          <tr><td>Still in the vault</td><td>{$(r.vault)}, waiting for the next tagged and approved invoice</td></tr>
        </tbody>
      </table>
      {r.donation && <a className="x" href={`https://explorer.solana.com/address/${r.donation}?cluster=devnet`} target="_blank" rel="noreferrer">My zakat receipt on Solana ↗</a>}
    </div>
  );
}
