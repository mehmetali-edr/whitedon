"use client";
// Zakat calculator and "My assets": works without a wallet. The list is kept only in this browser.
// If a wallet is connected, its test dollars on Solana devnet are added.
import Link from "next/link";
import { useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { useTokenBalance } from "./WalletCard";
import PeopleBar, { usePeople } from "./People";
import { ME, personKey } from "@/lib/people";
import ZakatWallets, { NO_WALLETS, type WalletSum } from "./ZakatWallets";
import { ASSETS_KEY, EMPTY_MANUAL, GOLD_NISAB_G, NISAB_METHODS, SILVER_NISAB_G, calcZakat, compareBases, methodOf, readSaved, usdOf, type Basis, type Manual } from "@/lib/zakatCalc";
import { CURRENCIES, both, rateLine, type Currency } from "@/lib/currency";
import { useFx } from "@/lib/useFx";
export { GOLD_NISAB_G, SILVER_NISAB_G };

type Price = { usdPerGram: number; source: "pyth" | "coingecko" | "fallback"; at: number };
type Assets = Manual;
const EMPTY: Assets = EMPTY_MANUAL;
const KEY = ASSETS_KEY;
const $ = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const priceSource = (p?: { source: string }) => (p?.source === "pyth" ? "Pyth oracle" : p?.source === "coingecko" ? "CoinGecko (PAX Gold / Kinesis Silver)" : "fixed demo price (price feeds unreachable)");

const FIELDS: { key: keyof Assets; label: string; unit: "g" | "$" }[] = [
  { key: "goldG", label: "Gold (jewellery, coins, bars)", unit: "g" },
  { key: "silverG", label: "Silver", unit: "g" },
  { key: "cash", label: "Cash and bank balances", unit: "$" },
  { key: "invest", label: "Investments, shares, crypto not in a wallet above (Bitcoin, exchanges)", unit: "$" },
  { key: "business", label: "Business stock for sale", unit: "$" },
  { key: "owed", label: "Money owed to you (likely to be repaid)", unit: "$" },
];

export function useMetals() {
  const [prices, setPrices] = useState<{ gold: Price; silver: Price } | null>(null);
  useEffect(() => {
    fetch("/api/metals").then((r) => r.json()).then(setPrices).catch(() => {});
  }, []);
  return prices;
}

/** The calculator for one person at a time: Me, or someone the donor pays zakat for (lib/people). */
export default function ZakatCalculator() {
  const [people] = usePeople();
  const person = people?.active ?? ME;
  return (
    <>
      <PeopleBar />
      {people && <Calc key={person} person={person} />}
    </>
  );
}

function Calc({ person }: { person: string }) {
  const { publicKey } = useWallet();
  const { bal } = useTokenBalance();
  const [v, setV] = useState<Assets>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [basis, setBasisRaw] = useState<Basis>("gold");
  // WhiteDon does not pick the nisab method: until the person chooses, both are shown
  const [chosen, setChosen] = useState(false);
  const setBasis = (b: Basis) => { setBasisRaw(b); setChosen(true); };
  const fx = useFx();
  const prices = useMetals();
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [wallets, setWallets] = useState<WalletSum>(NO_WALLETS);

  useEffect(() => {
    const s = readSaved(localStorage.getItem(personKey(KEY, person)));
    setV(s.v);
    setSavedAt(s.at ?? null);
    setBasisRaw(s.basis);
    setChosen(!!s.chosen);
    setLoaded(true);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!loaded) return;
    const at = new Date().toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
    localStorage.setItem(personKey(KEY, person), JSON.stringify({ v, basis, at, chosen, ...(fx.snap && fx.snap.currency !== "USD" ? { fx: fx.snap } : {}) }));
    setSavedAt(at);
  }, [v, basis, chosen, loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  const g = prices?.gold.usdPerGram ?? 0;
  const s = prices?.silver.usdPerGram ?? 0;
  // the connected wallet once: not again when its address is in "My wallets", and only while test money counts
  const onChain = person === ME && publicKey && bal && wallets.includeTest && !wallets.entries.includes("devnet:" + publicKey.toBase58()) ? bal : 0;
  // the same calculation as the zakat wallet (lib/zakatCalc), in cents
  const input = { manual: v, goldUsdPerG: g, silverUsdPerG: s, walletsReal: wallets.real, walletsTest: wallets.test, connectedTest: onChain || 0, includeTest: wallets.includeTest, priceSource: prices?.gold.source, unpriced: wallets.unpriced };
  const c = calcZakat({ ...input, basis });
  const compare = compareBases(input);
  const rows = c.rows.map((r) => ({ label: r.label, value: usdOf(r.cents), note: r.key === "gold" ? `${v.goldG} g × ${$(g)}` : r.key === "silver" ? `${v.silverG} g × ${$(s)}` : undefined }));
  const assets = usdOf(c.assets), net = usdOf(c.net), nisab = usdOf(c.nisab), above = c.above, due = usdOf(c.due), testPart = usdOf(c.testPart);
  const blocked = wallets.conflicts > 0;

  return (
    <>
      <div className="note" style={{ margin: "0 0 12px" }}>
        <b>An estimate, not a fatwa.</b> No wallet needed. Your list is saved only in this browser. Rules differ between schools (gold or silver nisab, jewellery, debts); ask a qualified scholar about your situation.
      </div>
      <ZakatWallets onChange={setWallets} person={person} />
      <div className="c-grid">
        <section id="assets" className="card pad grid" style={{ gap: 14, scrollMarginTop: 90 }}>
          <div className="row between">
            <h2 style={{ fontSize: 19 }}>2. Cash, gold and other assets</h2>
            {savedAt && <span className="note">Saved in this browser · {savedAt}</span>}
          </div>
          {FIELDS.map((f) => (
            <label key={f.key} className="row between" style={{ gap: 16 }}>
              <span>{f.label} ({f.unit === "g" ? "grams" : "$"})</span>
              <input className="input" style={{ maxWidth: 160 }} type="number" min={0} step={f.unit === "g" ? 1 : 100} value={v[f.key]}
                onChange={(e) => setV({ ...v, [f.key]: Math.max(0, Number(e.target.value)) })} />
            </label>
          ))}
          <label className="row between" style={{ gap: 16 }}>
            <span>Debts that are due now ($)</span>
            <input className="input" style={{ maxWidth: 160 }} type="number" min={0} step={100} value={v.debts} onChange={(e) => setV({ ...v, debts: Math.max(0, Number(e.target.value)) })} />
          </label>
          <div className="note">{onChain ? `Your connected wallet is included: ${$(onChain)} test dollars on Solana devnet.` : "Connect a wallet (top right) to add its test dollars on Solana automatically."}</div>
          <div className="row wrap" style={{ gap: 8 }}>
            <button className="btn ghost sm" onClick={() => setV(EMPTY)}>Clear my list</button>
            <button className="btn ghost sm" onClick={() => setV({ goldG: 40, silverG: 0, cash: 9000, invest: 2500, business: 0, owed: 0, debts: 1000 })}>Try an example</button>
          </div>

          <h2 style={{ fontSize: 19, marginTop: 6 }}>3. Nisab</h2>
          <div className="row wrap" style={{ gap: 8 }}>
            {NISAB_METHODS.map((m) => <button key={m.basis} className={"btn sm " + (chosen && basis === m.basis ? "" : "ghost")} onClick={() => setBasis(m.basis)} title={m.source}>{m.label}</button>)}
          </div>
          <details>
            <summary className="note">Compare the methods</summary>
          <div className="note" style={{ marginTop: 8 }}>
            Gold {$(g)} / g, silver {$(s)} / g · {priceSource(prices?.gold)}{prices ? `, ${new Date(prices.gold.at * 1000).toLocaleString()}` : ""}. Schools differ: many Hanafi scholars use the silver nisab (lower, so more people pay); many others use gold. WhiteDon does not choose for you.
          </div>
          <table className="table" style={{ fontSize: 13 }}>
            <thead><tr><th>Method</th><th>Nisab</th><th>Your result</th></tr></thead>
            <tbody>
              {compare.map((x) => (
                <tr key={x.basis} style={chosen && basis === x.basis ? { fontWeight: 700 } : undefined}>
                  <td>{x.label} <span className="note">· {x.source}</span></td>
                  <td>{$(usdOf(x.nisab))}</td>
                  <td>{x.above ? `above nisab: ${$(usdOf(x.due))} due` : "below nisab: none due"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </details>
          {c.nisabReview && <div className="verdict hold">Needs review: there is no live gold or silver price right now, so the nisab is not reliable and gold or silver you own is not counted.</div>}
        </section>

        <aside className="grid" style={{ gap: 16, alignContent: "start" }}>
          <section className="card pad grid" style={{ gap: 12 }}>
            <div className="row between">
              <h2 style={{ fontSize: 19 }}>4. Result</h2>
              <select className="input" style={{ maxWidth: 110 }} value={fx.currency} onChange={(e) => fx.choose(e.target.value as Currency)} aria-label="Show amounts in">
                {CURRENCIES.map((x) => <option key={x}>{x}</option>)}
              </select>
            </div>
            {fx.currency !== "USD" && <div className="note">{fx.snap ? `Shown in dollars and ${fx.currency}: ${rateLine(fx.snap)}. Payments are made in (test) dollars.` : `No ${fx.currency} rate could be read, so amounts stay in dollars.`}</div>}
            <div className="grid" style={{ gap: 10 }}>
              <div className="card pad stat" style={{ boxShadow: "none" }}><b>{$(net)}</b><span>net wealth</span></div>
              <div className="card pad stat" style={{ boxShadow: "none" }}><b>{$(nisab)}</b><span>nisab ({chosen ? methodOf(basis).label : "choose a method"})</span></div>
            </div>
            <div className="card pad" style={{ boxShadow: "none", background: "color-mix(in srgb, var(--brand) 8%, var(--surface))" }}>
              {!chosen ? (
                <div className="note"><b>Choose a nisab method in step 3</b> (yours or your scholar&apos;s choice).</div>
              ) : (
                <>
                  <div style={{ fontSize: 30, fontWeight: 800, color: above ? "var(--brand)" : "var(--muted)" }}>{$(due)}</div>
                  {fx.snap && fx.currency !== "USD" && <div className="note">{both(due, fx.snap)}</div>}
                  <div className="note">{above ? "Estimated zakat due: 2.5% of net wealth, once a lunar year (hawl) has passed above nisab." : "Below nisab, so no zakat is due. You can still give sadaqah to any campaign."}</div>
                </>
              )}
              {testPart > 0 && <div className="note" style={{ marginTop: 6 }}>Includes {$(testPart)} of test money on Solana devnet, counted for the demo only.</div>}
            </div>
            <div className="grid" style={{ gap: 6 }}>
              <span className="note"><b>Next:</b> {above ? "pay it with your wallet, or try the payment first with test money." : "nothing is due. You can still try the payment with test money."}</span>
              <Link className="btn" href="/zakat/wallet" onClick={() => sessionStorage.setItem("whitedon-zakat-demo", "0")}>Pay my zakat →</Link>
              <Link className="btn ghost sm" href="/zakat/wallet" onClick={() => sessionStorage.setItem("whitedon-zakat-demo", "1")}>Try it with test money (demo)</Link>
            </div>
            <details>
              <summary className="note">How it is counted</summary>
            <table className="table" style={{ fontSize: 13 }}>
              <tbody>
                {rows.filter((r) => r.value > 0).map((r) => (
                  <tr key={r.label}><td>{r.label}{r.note && <span className="muted"> · {r.note}</span>}</td><td style={{ textAlign: "right" }}>{$(r.value)}</td></tr>
                ))}
                {c.review.map((r) => <tr key={r.key}><td>{r.label} <span className="chip warn">needs review</span><span className="muted"> · {r.note}</span></td><td style={{ textAlign: "right" }}>–</td></tr>)}
                {v.debts > 0 && <tr><td>Debts due now</td><td style={{ textAlign: "right" }}>−{$(v.debts)}</td></tr>}
                <tr><td><b>Net wealth</b></td><td style={{ textAlign: "right" }}><b>{$(net)}</b></td></tr>
              </tbody>
            </table>
            </details>
            {blocked && <div className="verdict hold">A shared wallet is counted for two people, or its parts add up to more than it holds. Fix it in step 1; until then this is not a final figure.</div>}
            <div className="note">Total assets {$(assets)}. The zakat wallet reads this same list for {person === ME ? "you" : "this person"} (nothing goes in the link), which tracks the hawl with signed records on Solana and splits the payment across eligible campaigns.</div>
          </section>
        </aside>
      </div>
    </>
  );
}
