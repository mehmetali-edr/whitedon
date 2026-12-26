"use client";
// "My wallets" for the zakat estimate: money can sit in several wallets. The donor pastes addresses
// (read-only, kept only in this browser); we read every coin in them and price it. Coins we cannot
// price, possible spam, dust and NFTs are listed apart and counted only when the donor ticks them.
// Mainnet counts as real money; devnet is test money, shown apart.
import { useEffect, useState } from "react";
import { addWallet, addressKind, classify, coinKey, coinUsd, looksLikeAddress, walletTotals, type Coin, type Net, type WalletEntry, type WalletRead } from "@/lib/walletZakat";

const KEY = "whitedon-zakat-wallets";
const $ = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const px = (n: number) => (n >= 0.01 ? $(n) : "$" + n.toPrecision(2));
const short = (a: string) => a.slice(0, 4) + "…" + a.slice(-4);
const amt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: n < 1 ? 6 : 3 });
const coinName = (c: Coin) => (c.symbol || c.name || short(c.mint.split(":").pop()!)) + (c.chain ? " · " + c.chain : "");
const WHY = { unpriced: "no price found", spam: "possible spam: not verified or very little trading", dust: "worth less than $1", nft: "NFT" } as const;

export type WalletSum = { real: number; test: number; counted: number; includeTest: boolean };

export default function ZakatWallets({ onChange }: { onChange: (s: WalletSum) => void }) {
  const [list, setList] = useState<WalletEntry[]>([]);
  const [reads, setReads] = useState<Record<string, WalletRead>>({});
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [addr, setAddr] = useState("");
  const [net, setNet] = useState<Net>("mainnet");
  const [includeTest, setIncludeTest] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState<Record<string, boolean>>({});

  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) ?? "null");
      if (Array.isArray(s?.list)) setList(s.list);
      if (s?.picked && typeof s.picked === "object") setPicked(s.picked);
      if (s?.includeTest === false) setIncludeTest(false);
    } catch {}
    setLoaded(true);
  }, []);
  useEffect(() => { if (loaded) localStorage.setItem(KEY, JSON.stringify({ list, picked, includeTest })); }, [list, picked, includeTest, loaded]);

  const id = (w: WalletEntry) => w.net + ":" + w.address;
  useEffect(() => {
    for (const w of list) {
      if (reads[id(w)]) continue;
      setReads((r) => ({ ...r, [id(w)]: { ...w, ok: false } }));
      fetch(`/api/balances?net=${w.net}&address=${encodeURIComponent(w.address)}`)
        .then((r) => r.json())
        .then((j) => setReads((r) => ({ ...r, [id(w)]: { ...w, ok: !!j.ok, coins: j.coins, failed: j.failed, error: j.ok ? undefined : j.error ?? "Could not read" } })))
        .catch(() => setReads((r) => ({ ...r, [id(w)]: { ...w, ok: false, error: "Could not read" } })));
    }
  }, [list]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = list.map((w) => reads[id(w)] ?? { ...w, ok: false });
  const t = walletTotals(shown, picked, includeTest);
  useEffect(() => { onChange({ real: t.real, test: t.test, counted: t.counted, includeTest }); }, [t.real, t.test, t.counted, includeTest]); // eslint-disable-line react-hooks/exhaustive-deps

  const kind = addressKind(addr);
  const add = () => {
    const next = addWallet(list, { address: addr.trim(), net: kind === "evm" ? "evm" : net });
    if (next !== list) { setList(next); setAddr(""); }
  };
  const toggle = (k: string, on: boolean) => setPicked({ ...picked, [k]: on });

  return (
    <div className="grid" style={{ gap: 10 }}>
      <h2 style={{ fontSize: 19, marginTop: 6 }}>My wallets</h2>
      <div className="note">Money can sit in several wallets. Paste a Solana address (Phantom, Solflare…) or an EVM one (MetaMask, Trust…: Ethereum, BNB Chain, Base, Polygon, Arbitrum) and we read the coins in it at today&apos;s price. Bitcoin and exchange balances: type them in above. Read-only: nothing is signed, and the list stays in this browser.</div>
      <div className="row wrap" style={{ gap: 8 }}>
        <input className="input mono" style={{ flex: "1 1 260px" }} placeholder="Wallet address: Solana or 0x…" aria-label="Wallet address" value={addr} onChange={(e) => setAddr(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
        {kind !== "evm" && <select className="input" style={{ maxWidth: 170 }} value={net} onChange={(e) => setNet(e.target.value as Net)} aria-label="Network">
          <option value="mainnet">Mainnet (real)</option>
          <option value="devnet">Devnet (test)</option>
        </select>}
        {kind === "evm" && <span className="chip ok" style={{ alignSelf: "center" }}>EVM: Ethereum, BNB, Base, Polygon, Arbitrum</span>}
        <button className="btn sm" onClick={add} disabled={!looksLikeAddress(addr)}>Add</button>
      </div>

      {shown.map((r) => {
        const coins = (r.coins ?? []).filter((c) => classify(c) === "counted");
        return (
          <div key={id(r)} className="wallet-box">
            <div className="row between wrap" style={{ gap: 8 }}>
              <span><span className="mono">{short(r.address)}</span> <span className="note">{r.net === "evm" ? "EVM" : "Solana"}</span> <span className={`chip ${r.net !== "devnet" ? "ok" : ""}`}>{r.net !== "devnet" ? "real" : "test"}</span></span>
              <button className="linkish note" onClick={() => setList(list.filter((x) => id(x) !== id(r)))}>Remove</button>
            </div>
            {!r.coins && <div className="note">{r.error ?? "Reading every coin…"}</div>}
            {r.failed && r.failed.length > 0 && <div className="note">Could not read {r.failed.join(", ")} right now; try again later.</div>}
            {r.coins && r.coins.length === 0 && <div className="note">This wallet is empty.</div>}
            {coins.length > 0 && (
              <table className="table" style={{ fontSize: 13 }}>
                <tbody>
                  {(open[id(r)] ? coins : coins.slice(0, 8)).map((c) => {
                    const k = coinKey(r.net, c.mint);
                    return (
                      <tr key={c.mint}>
                        <td><label className="row" style={{ gap: 6 }}><input type="checkbox" checked={picked[k] !== false} onChange={(e) => toggle(k, e.target.checked)} /> <b>{coinName(c)}</b></label></td>
                        <td>{amt(c.amount)} × {px(c.price!)}</td>
                        <td style={{ textAlign: "right" }}>{$(coinUsd(c))}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            {coins.length > 8 && <button className="linkish note" onClick={() => setOpen({ ...open, [id(r)]: !open[id(r)] })}>{open[id(r)] ? "Show fewer" : `Show all ${coins.length} coins`}</button>}
          </div>
        );
      })}

      {t.left.length > 0 && (
        <details className="wallet-box">
          <summary><b>Not counted, check yourself ({t.left.length})</b> <span className="note">· tick a coin to count it</span></summary>
          <table className="table" style={{ fontSize: 13, marginTop: 8 }}>
            <tbody>
              {t.left.map((x) => {
                const k = coinKey(x.net, x.coin.mint);
                return (
                  <tr key={x.wallet + k}>
                    <td><label className="row" style={{ gap: 6 }}><input type="checkbox" disabled={x.usd <= 0} checked={picked[k] === true && x.usd > 0} onChange={(e) => toggle(k, e.target.checked)} /> {coinName(x.coin)}</label></td>
                    <td className="note">{amt(x.coin.amount)} · {WHY[x.cls]}{x.net === "devnet" ? " · test" : ""}</td>
                    <td style={{ textAlign: "right" }}>{x.usd > 0 ? $(x.usd) : "–"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </details>
      )}

      {shown.length > 0 && (
        <div className="note">
          Counted: real money <b>{$(t.real)}</b> · test money (Solana devnet) <b>{$(t.test)}</b>. Prices from Jupiter, DefiLlama and CoinGecko; an estimate. On EVM chains we read well-known tokens; a rare token may be missing. Short-term debts are usually deducted (enter them above); details vary by madhhab.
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
