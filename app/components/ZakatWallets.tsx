"use client";
// "Add your wallets", step 1 of the zakat calculator and the zakat wallet: money can sit in several
// wallets. The donor pastes addresses (read-only, kept only in this browser; both pages share the
// list); we read every coin and price it. Coins we cannot price, possible spam, dust and NFTs are
// listed apart and counted only when the donor ticks them. Solana addresses are checked on mainnet
// and devnet to tell real from test money; EVM addresses are read on five chains.
import { useEffect, useState } from "react";
import { allLists, usePeople } from "./People";
import { ME, overAllocated, ownedValue, personKey, personName, sharedConflicts } from "@/lib/people";
import { addWallet, normalAddress, normalList, addressKind, classify, coinKey, coinUsd, walletTotals, type Coin, type Net, type WalletEntry, type WalletRead } from "@/lib/walletZakat";

const KEY = "whitedon-zakat-wallets";
const $ = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const px = (n: number) => (n >= 0.01 ? $(n) : "$" + n.toPrecision(2));
const short = (a: string) => a.slice(0, 4) + "…" + a.slice(-4);
const amt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: n < 1 ? 6 : 3 });
const coinName = (c: Coin) => (c.symbol || c.name || short(c.mint.split(":").pop()!)) + (c.chain ? " · " + c.chain : "");
const WHY = { unpriced: "no price found", spam: "possible spam: not verified or very little trading", dust: "worth less than $1", nft: "NFT" } as const;

/** conflicts: shared wallets whose parts do not add up across people; no final summary until fixed */
/** unread: wallets still loading, failed, or read only in part */
/** unpriced: coins with no price that the person has not picked; listed as "needs review" */
export type WalletSum = { real: number; test: number; counted: number; includeTest: boolean; entries: string[]; conflicts: number; unpriced?: number; unread?: number };
export const NO_WALLETS: WalletSum = { real: 0, test: 0, counted: 0, includeTest: false, entries: [], conflicts: 0, unpriced: 0, unread: 1 };
type Pick = "auto" | Net;

async function read(w: WalletEntry): Promise<WalletRead> {
  try {
    const j = await (await fetch(`/api/balances?net=${w.net}&address=${encodeURIComponent(w.address)}`)).json();
    return { ...w, ok: !!j.ok, coins: j.coins, failed: j.failed, error: j.ok ? undefined : j.error ?? "Could not read this wallet" };
  } catch {
    return { ...w, ok: false, error: "Could not read this wallet right now" };
  }
}

export default function ZakatWallets({ onChange, step = 1, person = ME }: { onChange: (s: WalletSum) => void; step?: number; person?: string }) {
  const [people] = usePeople();
  const KEYP = personKey(KEY, person);
  const [list, setList] = useState<WalletEntry[]>([]);
  const [reads, setReads] = useState<Record<string, WalletRead>>({});
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [addr, setAddr] = useState("");
  const [net, setNet] = useState<Pick>("auto");
  // test money (devnet) is not real wealth: off unless the donor turns it on
  const [includeTest, setIncludeTest] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState("");

  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem(KEYP) ?? "null");
      if (Array.isArray(s?.list)) setList(normalList(s.list));
      if (s?.picked && typeof s.picked === "object") setPicked(s.picked);
      if (s?.includeTest === true) setIncludeTest(true);
    } catch {}
    setLoaded(true);
  }, []);
  useEffect(() => { if (loaded) localStorage.setItem(KEYP, JSON.stringify({ list, picked, includeTest })); }, [list, picked, includeTest, loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  const id = (w: WalletEntry) => w.net + ":" + w.address;
  useEffect(() => {
    for (const w of list) {
      if (reads[id(w)]) continue;
      setReads((r) => ({ ...r, [id(w)]: { ...w, ok: false } }));
      read(w).then((x) => setReads((r) => ({ ...r, [id(w)]: x })));
    }
  }, [list]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = list.map((w) => reads[id(w)] ?? { ...w, ok: false });
  // Shared wallets: the same address in other people's lists, with the part given to them.
  const others = loaded ? allLists(people, KEY).filter((x) => x.person !== person) : [];
  const sharesElsewhere = (w: WalletEntry) => others.flatMap((o) => o.list.filter((e) => e.net === w.net && e.address === w.address).map((e) => ({ person: o.person, share: e.share })));
  const own = (r: WalletRead, value: number) => {
    const away = sharesElsewhere(r).reduce((t, e) => t + (e.share ?? 0), 0);
    return ownedValue(value, list.find((x) => id(x) === id(r))?.share, away);
  };
  const t = walletTotals(shown, picked, includeTest, own);
  const setShare = (w: WalletEntry, share: number | undefined) => setList(list.map((x) => (id(x) === id(w) ? { ...x, share } : x)));
  // every shared wallet checked for all people together
  const fullOf = (w: WalletEntry) => {
    const r = reads[id(w)];
    if (!r?.coins) return 0;
    return r.coins.reduce((v, c) => {
      const cls = classify(c), k = coinKey(r.net, c.mint), usd = coinUsd(c);
      return v + ((cls === "counted" ? picked[k] !== false : picked[k] === true && usd > 0) ? usd : 0);
    }, 0);
  };
  const conflicts = sharedConflicts(list.map((w) => ({ wallet: id(w), value: fullOf(w), owners: [{ person, share: w.share }, ...sharesElsewhere(w)] }))).length;
  const unpriced = shown.reduce((n, w) => n + (reads[id(w)]?.coins ?? []).filter((c) => classify(c) === "unpriced" && !(picked[coinKey(reads[id(w)]!.net, c.mint)] === true && coinUsd(c) > 0)).length, 0);
  // the saved list itself not loaded yet counts as unread too
  const unread = (loaded ? 0 : 1) + shown.filter((w) => !reads[id(w)]?.ok || !reads[id(w)]?.coins || !!reads[id(w)]?.failed?.length).length;
  useEffect(() => { onChange({ real: t.real, test: t.test, counted: t.counted, includeTest, entries: list.map(id), conflicts, unpriced, unread }); }, [t.real, t.test, t.counted, includeTest, list.length, conflicts, unpriced, unread]); // eslint-disable-line react-hooks/exhaustive-deps

  const kind = addressKind(addr);
  const add = async () => {
    const a = normalAddress(addr);
    if (!kind) return;
    setNote("");
    let entry: WalletEntry;
    if (kind === "evm") entry = { address: a, net: "evm" };
    else if (net !== "auto") entry = { address: a, net };
    else {
      // Solana: real money on mainnet, or test money on devnet? Look at both.
      setAdding(true);
      const [m, d] = await Promise.all([read({ address: a, net: "mainnet" }), read({ address: a, net: "devnet" })]);
      setAdding(false);
      const has = (r: WalletRead) => !!r.coins?.length;
      const r = has(m) || !has(d) ? m : d;
      if (has(m) && has(d)) setNote("This address holds coins on mainnet and on devnet; added as mainnet (real money). Choose Devnet to add the test side too.");
      entry = { address: a, net: r.net };
      setReads((x) => ({ ...x, [id(entry)]: r }));
    }
    const next = addWallet(list, entry);
    if (next === list) return setNote("That wallet is already in the list.");
    setList(next);
    setAddr("");
  };
  const toggle = (k: string, on: boolean) => setPicked({ ...picked, [k]: on });

  /** What one wallet adds, and a status line that is never empty. */
  const status = (r: WalletRead) => {
    if (!r.coins) return { value: null as number | null, text: r.error ?? "Reading every coin…", full: 0 };
    if (r.coins.length === 0) return { value: 0, text: "This wallet is empty.", full: 0 };
    let value = 0, left = 0;
    for (const c of r.coins) {
      const cls = classify(c), k = coinKey(r.net, c.mint), usd = coinUsd(c);
      const on = cls === "counted" ? picked[k] !== false : picked[k] === true && usd > 0;
      if (on) value += usd;
      if (cls !== "counted") left++;
    }
    const counted = r.coins.length - left;
    const text = counted === 0 ? `Only uncounted coins (${left}): check below.` : `${counted} coin${counted === 1 ? "" : "s"} counted${left ? ` · ${left} to check below` : ""}`;
    const full = Math.round(value * 100) / 100;
    return { value: own(r, full), text, full };
  };

  return (
    <section id="wallets" className="card pad grid wallets-step" style={{ gap: 12, scrollMarginTop: 90 }}>
      <div className="row between wrap" style={{ gap: 12, alignItems: "flex-end" }}>
        <div>
          <h2 style={{ fontSize: 21 }}>{step}. Wallet balances</h2>
          <div className="note" style={{ maxWidth: 560 }}>Optional · Read-only. No signature needed.</div>
        </div>
        <div className="wallets-total">
          <span className="note">Mainnet balance</span>
          <b>{$(t.real)}</b>
          {t.test > 0 && <span className="note">+ {$(t.test)} test money (devnet)</span>}
        </div>
      </div>
      <div className="address-entry" title="Your wallet list is saved in this browser">
        <input className="input mono" style={{ flex: "1 1 300px", fontSize: 15 }} placeholder="Solana or EVM address (0x…)" aria-label="Wallet address" value={addr} onChange={(e) => setAddr(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
        {kind !== "evm" && (
          <select className="input" style={{ maxWidth: 150 }} value={net} onChange={(e) => setNet(e.target.value as Pick)} aria-label="Network">
            <option value="auto">Network: auto</option>
            <option value="mainnet">Mainnet (real)</option>
            <option value="devnet">Devnet (test)</option>
          </select>
        )}
        <button className="btn" onClick={add} disabled={!kind || adding}>{adding ? "Checking…" : "+ Add wallet"}</button>
      </div>
      {addr.trim() && !kind && <div className="note">That does not look like a Solana or EVM (0x…) address.</div>}
      {kind === "evm" && <div className="note">EVM address: we read Ethereum, BNB Chain, Base, Polygon and Arbitrum.</div>}
      {note && <div className="note">{note}</div>}

      {shown.map((r) => {
        const st = status(r);
        // a devnet wallet is test money: kept out of the wealth unless "Count test money too" is on
        const offTest = r.net === "devnet" && !includeTest;
        const coins = (r.coins ?? []).filter((c) => classify(c) === "counted");
        return (
          <div key={id(r)} className="wallet-box">
            <div className="row between wrap" style={{ gap: 8 }}>
              <span>
                <span className="mono">{short(r.address)}</span> <span className="note">{r.net === "evm" ? "EVM" : "Solana"}</span>{" "}
                <span className={`chip ${r.net !== "devnet" ? "ok" : ""}`}>{r.net !== "devnet" ? "real" : "test"}</span>
              </span>
              <span className="row" style={{ gap: 12 }}>
                {st.value !== null && (offTest ? <span className="note" title="Test money is not counted as wealth">{$(st.value)} test · not counted</span> : <b>{$(st.value)}</b>)}
                <button className="linkish note" onClick={() => setList(list.filter((x) => id(x) !== id(r)))}>Remove</button>
              </span>
            </div>
            <div className="note">{offTest && st.value ? "Test money (devnet): not counted as wealth. Turn on “Count test money too” below to try the demo with it." : st.text}</div>
            {(() => {
              const elsewhere = sharesElsewhere(r);
              const mine = list.find((x) => id(x) === id(r));
              const shares = [...elsewhere.map((e) => e.share ?? 0), mine?.share ?? 0];
              const whose = person === ME ? "mine" : personName(people, person) + "'s";
              return (
                <>
                  {elsewhere.length > 0 && (
                    <div className="note">Shared with {elsewhere.map((e) => `${personName(people, e.person)} (${e.share !== undefined ? $(e.share) : "the rest"})`).join(", ")}. {st.full ? `Wallet total ${$(st.full)}; counted here ${$(st.value ?? 0)}.` : ""}</div>
                  )}
                  {elsewhere.some((e) => e.share === undefined) && mine?.share === undefined && <div className="verdict hold">Two people count the rest of this wallet. Give one of them a fixed part, so the money is counted once.</div>}
                  {st.full > 0 && overAllocated(st.full, shares) && <div className="verdict hold">The parts of this wallet add up to more than it holds ({$(st.full)}). Lower one of them.</div>}
                  {(person !== ME || elsewhere.length > 0) && (
                    <label className="row wrap" style={{ gap: 8 }}>
                      <span className="note">Only part of it is {whose}: $</span>
                      <input className="input" style={{ maxWidth: 120 }} type="number" min={0} placeholder="all" value={mine?.share ?? ""} onChange={(e) => setShare(r, e.target.value === "" ? undefined : Math.max(0, Number(e.target.value)))} aria-label="Part of this wallet" />
                    </label>
                  )}
                </>
              );
            })()}
            {r.failed && r.failed.length > 0 && <div className="note">Couldn&apos;t read {r.failed.join(", ")} right now; try again later.</div>}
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
          Prices from Jupiter, DefiLlama and CoinGecko; an estimate. On EVM chains we read well-known tokens; a rare token may be missing. Bitcoin and exchange balances go in the next step.
        </div>
      )}
      {t.test > 0 && (
        <label className="row" style={{ gap: 8 }}>
          <input type="checkbox" checked={includeTest} onChange={(e) => setIncludeTest(e.target.checked)} />
          <span className="note">Count test money too · Demo only, no real value</span>
        </label>
      )}
    </section>
  );
}
