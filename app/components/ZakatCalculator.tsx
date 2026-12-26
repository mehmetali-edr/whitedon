"use client";
// Zakat calculator and "My assets": works without a wallet. The list is kept only in this browser.
// If a wallet is connected, its test dollars on Solana devnet are added.
import Link from "next/link";
import { useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { useTokenBalance } from "./WalletCard";
import PeopleBar, { usePeople } from "./People";
import { ME, personKey } from "@/lib/people";
import ZakatWallets, { type WalletSum } from "./ZakatWallets";

type Price = { usdPerGram: number; source: "pyth" | "coingecko" | "fallback"; at: number };
type Assets = { goldG: number; silverG: number; cash: number; invest: number; business: number; owed: number; debts: number };
const EMPTY: Assets = { goldG: 0, silverG: 0, cash: 0, invest: 0, business: 0, owed: 0, debts: 0 };
const KEY = "whitedon-my-assets";
export const GOLD_NISAB_G = 85;
export const SILVER_NISAB_G = 595;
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
  const [basis, setBasis] = useState<"gold" | "silver">("gold");
  const prices = useMetals();
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [wallets, setWallets] = useState<WalletSum>({ real: 0, test: 0, counted: 0, includeTest: true, entries: [] });

  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem(personKey(KEY, person)) ?? "null");
      if (s?.v) {
        setV({ ...EMPTY, ...s.v });
        setSavedAt(s.at ?? null);
        if (s.basis === "silver") setBasis("silver");
      }
    } catch {}
    setLoaded(true);
  }, []);
  useEffect(() => {
    if (!loaded) return;
    const at = new Date().toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
    localStorage.setItem(personKey(KEY, person), JSON.stringify({ v, basis, at }));
    setSavedAt(at);
  }, [v, basis, loaded]);

  const g = prices?.gold.usdPerGram ?? 0;
  const s = prices?.silver.usdPerGram ?? 0;
  // the connected wallet once: not again when its address is in "My wallets", and only while test money counts
  const onChain = person === ME && publicKey && bal && wallets.includeTest && !wallets.entries.includes("devnet:" + publicKey.toBase58()) ? bal : 0;
  const rows = [
    { label: "Gold", value: v.goldG * g, note: `${v.goldG} g × ${$(g)}` },
    { label: "Silver", value: v.silverG * s, note: `${v.silverG} g × ${$(s)}` },
    { label: "Cash and bank", value: v.cash },
    { label: "Investments and crypto", value: v.invest },
    { label: "Business stock", value: v.business },
    { label: "Money owed to you", value: v.owed },
    ...(onChain ? [{ label: "Connected wallet: test dollars (tUSD)", value: onChain }] : []),
    ...(wallets.real ? [{ label: "My wallets (real money)", value: wallets.real }] : []),
    ...(wallets.test && wallets.includeTest ? [{ label: "My wallets on Solana devnet (test money)", value: wallets.test }] : []),
  ];
  const assets = rows.reduce((t, r) => t + r.value, 0);
  const net = Math.max(0, assets - v.debts);
  const nisab = basis === "gold" ? GOLD_NISAB_G * g : SILVER_NISAB_G * s;
  const above = nisab > 0 && net >= nisab;
  const due = above ? Math.floor(net * 0.025 * 100) / 100 : 0;
  const outside = Math.max(0, Math.round(assets - onChain));
  const testPart = onChain + (wallets.includeTest ? wallets.test : 0);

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
            <button className={"btn sm " + (basis === "gold" ? "" : "ghost")} onClick={() => setBasis("gold")}>Gold ({GOLD_NISAB_G} g)</button>
            <button className={"btn sm " + (basis === "silver" ? "" : "ghost")} onClick={() => setBasis("silver")}>Silver ({SILVER_NISAB_G} g)</button>
          </div>
          <div className="note">
            Gold {$(g)} / g, silver {$(s)} / g · live from {priceSource(prices?.gold)}. Many Hanafi scholars use the silver nisab (lower, so more people pay); many others use gold.
          </div>
        </section>

        <aside className="grid" style={{ gap: 16, alignContent: "start" }}>
          <section className="card pad grid" style={{ gap: 12 }}>
            <h2 style={{ fontSize: 19 }}>4. Result</h2>
            <div className="grid" style={{ gap: 10 }}>
              <div className="card pad stat" style={{ boxShadow: "none" }}><b>{$(net)}</b><span>net wealth</span></div>
              <div className="card pad stat" style={{ boxShadow: "none" }}><b>{$(nisab)}</b><span>nisab ({basis})</span></div>
            </div>
            <div className="card pad" style={{ boxShadow: "none", background: "color-mix(in srgb, var(--brand) 8%, var(--surface))" }}>
              <div style={{ fontSize: 30, fontWeight: 800, color: above ? "var(--brand)" : "var(--muted)" }}>{$(due)}</div>
              <div className="note">{above ? "Estimated zakat due: 2.5% of net wealth, once a lunar year (hawl) has passed above nisab." : "Below nisab, so no zakat is due. You can still give sadaqah to any campaign."}</div>
              {testPart > 0 && <div className="note" style={{ marginTop: 6 }}>Includes {$(testPart)} of test money on Solana devnet, counted for the demo only.</div>}
            </div>
            <table className="table" style={{ fontSize: 13 }}>
              <tbody>
                {rows.filter((r) => r.value > 0).map((r) => (
                  <tr key={r.label}><td>{r.label}{r.note && <span className="muted"> · {r.note}</span>}</td><td style={{ textAlign: "right" }}>{$(r.value)}</td></tr>
                ))}
                {v.debts > 0 && <tr><td>Debts due now</td><td style={{ textAlign: "right" }}>−{$(v.debts)}</td></tr>}
                <tr><td><b>Net wealth</b></td><td style={{ textAlign: "right" }}><b>{$(net)}</b></td></tr>
              </tbody>
            </table>
            <Link className="btn" href={`/zakat/wallet?outside=${outside}&debts=${Math.round(v.debts)}&basis=${basis}`}>Pay with the zakat wallet →</Link>
            <div className="note">Your totals go to the zakat wallet, which tracks the hawl with signed records on Solana and splits the payment across eligible campaigns.</div>
          </section>
        </aside>
      </div>
    </>
  );
}
