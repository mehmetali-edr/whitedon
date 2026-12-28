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
import { ASSETS_KEY, EMPTY_MANUAL, GOLD_NISAB_G, NISAB_METHODS, SILVER_NISAB_G, calcZakat, compareBases, methodOf, readSaved, usdOf, type Basis, type Manual, KARATS, karatKey, pureGoldG } from "@/lib/zakatCalc";
import { CURRENCIES, both, rateLine, type Currency } from "@/lib/currency";
import CardPayButton, { useCardPayments } from "@/components/CardPayButton";
import { priceLabel, stateOf, unavailable, usable, validPrice, withDemo, withManual, type Metal, type MetalPrice, type MetalPrices } from "@/lib/metalPricing";
import { useFx } from "@/lib/useFx";
export { GOLD_NISAB_G, SILVER_NISAB_G };

type Assets = Manual;
const EMPTY: Assets = EMPTY_MANUAL;
const KEY = ASSETS_KEY;
const $ = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const priceSource = (p?: MetalPrice | null) => priceLabel(p);

const FIELDS: { key: keyof Assets; label: string; unit: "g" | "$" }[] = [
  { key: "silverG", label: "Silver", unit: "g" },
  { key: "cash", label: "Cash and bank balances", unit: "$" },
  { key: "invest", label: "Investments, shares, crypto not in a wallet above (Bitcoin, exchanges)", unit: "$" },
  { key: "business", label: "Business stock for sale", unit: "$" },
  { key: "owed", label: "Money owed to you (likely to be repaid)", unit: "$" },
];

const MANUAL_KEY = "whitedon-manual-metal";
type ManualPrices = Partial<Record<Metal, number>>;
/**
 * Gold and silver prices for the calculator and the zakat wallet: one hook, one set of rules
 * (lib/metalPricing). null = still loading. A failed read is "unavailable", never a made-up price.
 * A price the person typed in (this browser only) is used only for a metal with no usable live price,
 * and is labelled "manual". demo: the practice track fills a missing price with the labelled demo price;
 * the personal track never does.
 */
export function useMetals(opts: { demo?: boolean } = {}) {
  const [raw, setRaw] = useState<MetalPrices | null>(null);
  const [manual, setManualRaw] = useState<ManualPrices>({});
  useEffect(() => {
    try { const m = JSON.parse(localStorage.getItem(MANUAL_KEY) ?? "{}"); setManualRaw({ gold: validPrice(m?.gold) ?? undefined, silver: validPrice(m?.silver) ?? undefined }); } catch {}
    const now = Math.floor(Date.now() / 1000);
    const down = { gold: unavailable(now), silver: unavailable(now) };
    fetch("/api/metals").then((r) => (r.ok ? r.json() : down)).then((j) => setRaw(j?.gold && j?.silver ? j : down)).catch(() => setRaw(down));
  }, []);
  const setManual = (m: Metal, v: number | null) => {
    const n = { ...manual, [m]: validPrice(v) ?? undefined };
    setManualRaw(n);
    localStorage.setItem(MANUAL_KEY, JSON.stringify(n));
  };
  if (!raw) return null;
  const now = Math.floor(Date.now() / 1000);
  const one = (m: Metal) => (opts.demo ? withDemo(raw[m], m, now) : withManual(raw[m], manual[m], now)) ?? raw[m];
  return { gold: one("gold"), silver: one("silver"), live: raw, manual, setManual };
}
export type Metals = NonNullable<ReturnType<typeof useMetals>>;

/** Each metal's price and where it came from; a metal with no usable price can be typed in (manual). */
export function PriceStatus({ prices, demo = false }: { prices: Metals | null; demo?: boolean }) {
  const [draft, setDraft] = useState<Record<Metal, string>>({ gold: "", silver: "" });
  if (!prices) return <div className="note">Loading today&apos;s gold and silver prices…</div>;
  return (
    <div className="grid" style={{ gap: 6 }}>
      {(["gold", "silver"] as const).map((m) => {
        const p = prices[m];
        const st = stateOf(p);
        return (
          <div key={m} className="grid" style={{ gap: 4 }}>
            <span className="note">{m === "gold" ? "Gold" : "Silver"}: {p.usdPerGram ? `$${p.usdPerGram.toFixed(2)} / g · ` : ""}{priceLabel(p)}</span>
            {st === "manual" && <span className="note">You entered this price. It is kept with your calculation and labelled as yours. <button className="linkish x" onClick={() => prices.setManual(m, null)}>Remove it</button></span>}
            {!demo && !usable(prices.live[m]) && st !== "manual" && (
              <span className="row wrap" style={{ gap: 6 }}>
                <span className="note">{st === "stale" ? "This price is not current." : "No live price right now."} Enter today&apos;s {m} price yourself ($ per gram):</span>
                <input className="input" style={{ maxWidth: 110 }} type="number" min={0} step={0.01} value={draft[m]} onChange={(e) => setDraft({ ...draft, [m]: e.target.value })} aria-label={`${m} price per gram`} />
                <button className="btn ghost sm" disabled={!validPrice(draft[m])} onClick={() => prices.setManual(m, Number(draft[m]))}>Use my price</button>
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** What a result means when a price is missing: never "no zakat due" without a nisab to compare with. */
export const resultText = (status: "due" | "below" | "at-least" | "unknown") =>
  status === "due" ? "Estimated zakat due: 2.5% of net wealth, once a lunar year (hawl) has passed above nisab."
  : status === "below" ? "Below nisab, so no zakat is due. You can still give sadaqah to any campaign."
  : status === "at-least" ? "At least this much: gold or silver you own has no usable price yet, so it is not counted. Not a final figure."
  : "No result yet: a gold or silver price this needs is missing, so WhiteDon cannot say whether zakat is due.";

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
  const goldState = prices ? stateOf(prices.gold) : "loading", silverState = prices ? stateOf(prices.silver) : "loading";
  // the connected wallet once: not again when its address is in "My wallets", and only while test money counts
  const onChain = person === ME && publicKey && bal && wallets.includeTest && !wallets.entries.includes("devnet:" + publicKey.toBase58()) ? bal : 0;
  // the same calculation as the zakat wallet (lib/zakatCalc), in cents
  const input = { manual: v, goldUsdPerG: g, silverUsdPerG: s, walletsReal: wallets.real, walletsTest: wallets.test, connectedTest: onChain || 0, includeTest: wallets.includeTest, goldState, silverState, unpriced: wallets.unpriced };
  const c = calcZakat({ ...input, basis });
  const compare = compareBases(input);
  const rows = c.rows.map((r) => ({ label: r.label, value: usdOf(r.cents), note: r.key === "gold" ? `${r.note} × ${$(g)}` : r.key === "silver" ? `${v.silverG} g × ${$(s)}` : undefined }));
  const assets = usdOf(c.assets), net = usdOf(c.net), nisab = usdOf(c.nisab), above = c.above, due = usdOf(c.due), testPart = usdOf(c.testPart);
  const blocked = wallets.conflicts > 0;
  const card = useCardPayments();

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
          <fieldset className="grid" style={{ gap: 8, border: 0, padding: 0, margin: 0 }}>
            <legend style={{ marginBottom: 6 }}>Gold (jewellery, coins, bars), in grams by karat</legend>
            {KARATS.map((k) => (
              <label key={k} className="row between" style={{ gap: 16 }}>
                <span className="note">{k === 24 ? "24 karat (pure gold, bars and coins)" : `${k} karat`}</span>
                <input className="input" style={{ maxWidth: 160 }} type="number" min={0} step={1} value={v[karatKey(k)]} aria-label={`Gold, ${k} karat, grams`}
                  onChange={(e) => setV({ ...v, [karatKey(k)]: Math.max(0, Number(e.target.value)) })} />
              </label>
            ))}
            {KARATS.some((k) => k !== 24 && v[karatKey(k)] > 0) && <div className="note">Counted as {pureGoldG(v)} g of pure gold (grams × karat ÷ 24). Ask your scholar about jewellery you wear.</div>}
          </fieldset>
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
            <button className="btn ghost sm" onClick={() => setV({ ...EMPTY_MANUAL, goldG: 40, cash: 9000, invest: 2500, debts: 1000 })}>Try an example</button>
          </div>

          <h2 style={{ fontSize: 19, marginTop: 6 }}>3. Nisab</h2>
          <div className="row wrap" style={{ gap: 8 }}>
            {NISAB_METHODS.map((m) => <button key={m.basis} className={"btn sm " + (chosen && basis === m.basis ? "" : "ghost")} onClick={() => setBasis(m.basis)} title={m.source}>{m.label}</button>)}
          </div>
          <details>
            <summary className="note">Compare the methods</summary>
          <div className="note" style={{ marginTop: 8 }}>
            Schools differ: many Hanafi scholars use the silver nisab (lower, so more people pay); many others use gold. WhiteDon does not choose for you.
          </div>
          <table className="table" style={{ fontSize: 13 }}>
            <thead><tr><th>Method</th><th>Nisab</th><th>Your result</th></tr></thead>
            <tbody>
              {compare.map((x) => (
                <tr key={x.basis} style={chosen && basis === x.basis ? { fontWeight: 700 } : undefined}>
                  <td>{x.label} <span className="note">· {x.source}</span></td>
                  <td>{$(usdOf(x.nisab))}</td>
                  <td>{x.status === "unknown" ? "no price: cannot tell" : x.status === "at-least" ? `above nisab: at least ${$(usdOf(x.due))}` : x.above ? `above nisab: ${$(usdOf(x.due))} due` : "below nisab: none due"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </details>
          <PriceStatus prices={prices} />
          {c.nisabReview && <div className="verdict hold">Needs review: there is no usable {methodOf(basis).metal} price right now, so there is no nisab to compare with and no result.</div>}
          {!c.nisabReview && c.missing.length > 0 && <div className="verdict hold">Needs review: {c.missing.join(" and ")} you own has no usable price, so it is not counted and the result is not final.</div>}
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
              <div className="card pad stat" style={{ boxShadow: "none" }}><b>{c.nisabReview ? "–" : $(nisab)}</b><span>nisab ({chosen ? methodOf(basis).label : "choose a method"})</span></div>
            </div>
            <div className="card pad" style={{ boxShadow: "none", background: "color-mix(in srgb, var(--brand) 8%, var(--surface))" }}>
              {!chosen ? (
                <div className="note"><b>Choose a nisab method in step 3</b> (yours or your scholar&apos;s choice).</div>
              ) : (
                <>
                  <div style={{ fontSize: 30, fontWeight: 800, color: above ? "var(--brand)" : "var(--muted)" }}>{c.status === "unknown" ? "–" : (c.status === "at-least" ? "≥ " : "") + $(due)}</div>
                  {fx.snap && fx.currency !== "USD" && c.status !== "unknown" && <div className="note">{both(due, fx.snap)}</div>}
                  <div className="note">{resultText(c.status)}</div>
                </>
              )}
              {testPart > 0 && <div className="note" style={{ marginTop: 6 }}>Includes {$(testPart)} of test money on Solana devnet, counted for the demo only.</div>}
            </div>
            <div className="grid" style={{ gap: 6 }}>
              <span className="note"><b>Next:</b> {c.status === "due" ? (card ? "pay it with your wallet, or by card or Aani (test), or try the wallet payment first with test money." : "pay it with your wallet, or try the payment first with test money.") : c.status === "below" ? "nothing is due. You can still try the payment with test money." : "wait for a live price, or enter the price yourself above. You can still try the payment with test money."}</span>
              <div className="row wrap" style={{ gap: 10, alignItems: "flex-start" }}>
                <span className="grid" style={{ gap: 4 }}>
                  <Link className="btn" href="/zakat/wallet" onClick={() => sessionStorage.setItem("whitedon-zakat-demo", "0")}>Pay my zakat →</Link>
                  <span className="note" style={{ fontSize: 12 }}>With your Solana wallet</span>
                </span>
                <CardPayButton purpose="zakat" from="calculator" usdCents={chosen && c.status === "due" && !blocked && c.due > 0 ? c.due : null} />
              </div>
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
