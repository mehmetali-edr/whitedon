"use client";
// "My wallets" for the zakat estimate: money can sit in several wallets. The donor pastes addresses
// (read-only, kept only in this browser); we read SOL and USDC. Mainnet counts as real money; devnet
// is test money for the demo, shown apart and counted only when the box is ticked.
import { useEffect, useState } from "react";
import { addWallet, looksLikeAddress, walletTotals, type Net, type WalletEntry, type WalletRead } from "@/lib/walletZakat";

const KEY = "whitedon-zakat-wallets";
const $ = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const short = (a: string) => a.slice(0, 4) + "…" + a.slice(-4);

export type WalletSum = { real: number; test: number; counted: number; includeTest: boolean };

export default function ZakatWallets({ onChange }: { onChange: (s: WalletSum) => void }) {
  const [list, setList] = useState<WalletEntry[]>([]);
  const [reads, setReads] = useState<Record<string, WalletRead>>({});
  const [solUsd, setSolUsd] = useState<number | null>(null);
  const [addr, setAddr] = useState("");
  const [net, setNet] = useState<Net>("mainnet");
  const [includeTest, setIncludeTest] = useState(true);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) ?? "null");
      if (Array.isArray(s?.list)) setList(s.list);
      if (s?.includeTest === false) setIncludeTest(false);
    } catch {}
    setLoaded(true);
  }, []);
  useEffect(() => { if (loaded) localStorage.setItem(KEY, JSON.stringify({ list, includeTest })); }, [list, includeTest, loaded]);

  const id = (w: WalletEntry) => w.net + ":" + w.address;
  useEffect(() => {
    for (const w of list) {
      if (reads[id(w)]) continue;
      setReads((r) => ({ ...r, [id(w)]: { ...w, ok: false } }));
      fetch(`/api/balances?net=${w.net}&address=${encodeURIComponent(w.address)}`)
        .then((r) => r.json())
        .then((j) => {
          if (j.solUsd) setSolUsd(j.solUsd);
          setReads((r) => ({ ...r, [id(w)]: { ...w, ok: !!j.ok, bal: j.bal, error: j.ok ? undefined : j.error ?? "Could not read" } }));
        })
        .catch(() => setReads((r) => ({ ...r, [id(w)]: { ...w, ok: false, error: "Could not read" } })));
    }
  }, [list]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = list.map((w) => reads[id(w)] ?? { ...w, ok: false });
  const t = walletTotals(shown, solUsd, includeTest);
  useEffect(() => { onChange({ real: t.real, test: t.test, counted: t.counted, includeTest }); }, [t.real, t.test, t.counted, includeTest]); // eslint-disable-line react-hooks/exhaustive-deps

  const add = () => {
    const next = addWallet(list, { address: addr, net });
    if (next !== list) { setList(next); setAddr(""); }
  };

  return (
    <div className="grid" style={{ gap: 10 }}>
      <h2 style={{ fontSize: 19, marginTop: 6 }}>My wallets</h2>
      <div className="note">Money can sit in several wallets. Paste an address to read its SOL and USDC on Solana. Read-only: nothing is signed, and the list stays in this browser.</div>
      <div className="row wrap" style={{ gap: 8 }}>
        <input className="input mono" style={{ flex: "1 1 260px" }} placeholder="Solana wallet address" value={addr} onChange={(e) => setAddr(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
        <select className="input" style={{ maxWidth: 170 }} value={net} onChange={(e) => setNet(e.target.value as Net)} aria-label="Network">
          <option value="mainnet">Mainnet (real)</option>
          <option value="devnet">Devnet (test)</option>
        </select>
        <button className="btn sm" onClick={add} disabled={!looksLikeAddress(addr)}>Add</button>
      </div>
      {shown.length > 0 && (
        <table className="table" style={{ fontSize: 13 }}>
          <tbody>
            {shown.map((r) => (
              <tr key={id(r)}>
                <td><span className="mono">{short(r.address)}</span> <span className={`chip ${r.net === "mainnet" ? "ok" : ""}`}>{r.net === "mainnet" ? "real" : "test"}</span></td>
                <td>{r.bal ? `${r.bal.sol.toFixed(3)} SOL · ${r.bal.usdc.toFixed(2)} USDC${r.net === "devnet" && r.bal.tusd ? ` · ${r.bal.tusd.toFixed(2)} tUSD` : ""}` : r.error ?? "Reading…"}</td>
                <td style={{ textAlign: "right" }}><button className="linkish" onClick={() => setList(list.filter((x) => id(x) !== id(r)))}>Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {shown.length > 0 && (
        <div className="note">
          Real money (mainnet): <b>{$(t.real)}</b> · Test money (devnet): <b>{$(t.test)}</b>
          {solUsd ? ` · SOL at ${$(solUsd)} (CoinGecko)` : t.missingPrice ? " · SOL price unavailable, SOL not counted" : ""}. An estimate.
        </div>
      )}
      {t.test > 0 && (
        <label className="row" style={{ gap: 8 }}>
          <input type="checkbox" checked={includeTest} onChange={(e) => setIncludeTest(e.target.checked)} />
          <span className="note">Count test money too (for the demo; test money has no real value)</span>
        </label>
      )}
    </div>
  );
}
