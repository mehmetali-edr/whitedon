"use client";
// Zakat wallet: nisab from a live gold/silver price, the hawl tracked with records the donor signs
// in their own wallet, then one signature that pays zakat (kind 1, which the program only accepts
// for eligible campaigns) across campaigns, plus optional sadaqah, with the yearly receipt memo in
// the same transaction.
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { CAMPAIGNS, metaById } from "@/lib/catalog";
import { canTakeGifts } from "@/lib/orgTypes";
import { isPublicId } from "@/lib/publicTotals";
import { MINT, confirmTx, explorer, isUsdc, usd } from "@/lib/chain";
import { KIND, buildDonateTx, preflight } from "@/lib/donate";
import { programError } from "@/lib/errors";
import { memoIx } from "@/lib/memo";
import { sendMemo } from "@/lib/walletMemo";
import { useChain, refreshChain } from "@/lib/useChain";
import { useOrgs } from "@/lib/useOrgs";
import { useTokenBalance } from "@/components/WalletCard";
import { GOLD_NISAB_G, SILVER_NISAB_G, priceSource, useMetals } from "@/components/ZakatCalculator";
import type { Madhhab, Split, ZakatState } from "@/lib/hawl";
import { Glyph } from "@/components/Glyph";
import ZakatWallets, { type WalletSum } from "@/components/ZakatWallets";
import PeopleBar, { usePeople } from "@/components/People";
import { ME, WAKALAH_NOTE, personHash, personName } from "@/lib/people";

/** Mirrors the program's rule: zakat only reaches these categories (disaster relief, scholarships). */
const ELIGIBLE = [0, 5];
const MADHHAB: { key: Madhhab; name: string; rule: string }[] = [
  { key: "hanafi", name: "Hanafi", rule: "Only the start and the end of the year count. Dipping below nisab in between does not stop the hawl; losing everything does." },
  { key: "shafii", name: "Shafi'i", rule: "Wealth must stay at or above nisab the whole year. A checkpoint below nisab stops the hawl." },
  { key: "hanbali", name: "Hanbali", rule: "Like Shafi'i: falling below nisab during the year stops the hawl." },
];
type View = ZakatState & { hawlSecs: number; secondsLeft: number | null; complete: boolean };

async function api<T>(body: object): Promise<T> {
  const r = await fetch("/api/zakat", { method: "POST", body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error);
  return j;
}

export default function ZakatWalletPage() {
  return (
    <Suspense fallback={<div className="card pad note">Loading…</div>}>
      <ZakatWallet />
    </Suspense>
  );
}

/** One person at a time: Me, or someone the donor pays zakat for (wakalah, lib/people). */
function ZakatWallet() {
  const [people] = usePeople();
  const person = people?.active ?? ME;
  const [hash, setHash] = useState<string | undefined | null>(null);
  useEffect(() => {
    if (!people) return;
    setHash(null);
    personHash(people.salt, person).then(setHash);
  }, [people, person]);
  return (
    <>
      <PeopleBar />
      {people && hash !== null && <PersonWallet key={person} person={person} personHash={hash} name={personName(people, person)} />}
    </>
  );
}

function PersonWallet({ person, personHash: ph, name }: { person: string; personHash?: string; name: string }) {
  const forOther = person !== ME;
  const [onBehalf, setOnBehalf] = useState(false);
  const q = useSearchParams();
  const { connection } = useConnection();
  const wallet = useWallet();
  const { publicKey, sendTransaction } = wallet;
  const { setVisible } = useWalletModal();
  const { bal, refresh } = useTokenBalance();
  const { state } = useChain();
  const orgs = useOrgs();
  const prices = useMetals();
  const [wallets, setWallets] = useState<WalletSum>({ real: 0, test: 0, counted: 0, includeTest: true, entries: [] });
  const [outside, setOutside] = useState(Number(q.get("outside") ?? 0) || 0);
  const [debts, setDebts] = useState(Number(q.get("debts") ?? 0) || 0);
  const [basis, setBasis] = useState<"gold" | "silver">(q.get("basis") === "silver" ? "silver" : "gold");
  const [madhhab, setMadhhabState] = useState<Madhhab>("hanafi");
  // Demo wealth: labelled test numbers so anyone can try the whole cycle; real wallets keep real rules.
  const [demo, setDemo] = useState(false);
  const [topping, setTopping] = useState(false);
  useEffect(() => {
    const m = localStorage.getItem("whitedon-madhhab");
    if (m === "hanafi" || m === "shafii" || m === "hanbali") setMadhhabState(m);
  }, []);
  const setMadhhab = (m: Madhhab) => {
    setMadhhabState(m);
    localStorage.setItem("whitedon-madhhab", m);
  };
  const [v, setV] = useState<View | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; sig?: string } | null>(null);
  const [niyyah, setNiyyah] = useState(false);
  const [custom, setCustom] = useState<Record<number, number>>({});
  const [sadaqah, setSadaqah] = useState<{ campaign: number; amount: number }>({ campaign: 0, amount: 0 });

  const w = publicKey?.toBase58() ?? "";
  const load = useCallback(async () => {
    if (!w) return setV(null);
    const r = await fetch("/api/zakat?wallet=" + w + (ph ? "&person=" + ph : ""), { cache: "no-store" });
    if (r.ok) setV(await r.json());
  }, [w, ph]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => { if (v?.hawl) setMadhhabState(v.hawl.madhhab); }, [v?.hawl]);

  const g = prices?.gold.usdPerGram ?? 0, s = prices?.silver.usdPerGram ?? 0;
  const nisab = Math.round((basis === "gold" ? GOLD_NISAB_G * g : SILVER_NISAB_G * s) * 100) / 100;
  // The connected wallet pays (test dollars on devnet). It counts toward nisab once: not again when
  // its address is also in "My wallets", and only while test money is counted.
  const connectedListed = !!publicKey && wallets.entries.includes("devnet:" + publicKey.toBase58());
  // Someone else's zakat: their money is in their own wallets (step 1), not in the payer's.
  const connectedPart = !forOther && wallets.includeTest && !connectedListed ? bal ?? 0 : 0;
  const balance = Math.max(0, Math.round((connectedPart + wallets.counted + outside - debts) * 100) / 100);
  const due = balance >= nisab && nisab > 0 ? Math.floor(balance * 0.025 * 100) / 100 : 0;
  const left = v?.hawl ? Math.max(0, v.hawl.startedAt + v.hawlSecs - Math.floor(now / 1000)) : null;
  const complete = left === 0;

  const open = (m: { id: number; org: string }) => isPublicId(m.id) && canTakeGifts(orgs?.orgs, m.org);
  const eligible = CAMPAIGNS.filter((m) => ELIGIBLE.includes(m.category) && open(m));
  const others = CAMPAIGNS.filter((m) => !ELIGIBLE.includes(m.category) && open(m));
  // Rule-based suggestion (explained on screen, not AI): split by what each campaign still needs.
  const plan = useMemo(() => {
    const need = eligible.map((m) => {
      const c = state?.campaigns.find((x) => x.id === m.id);
      if (c?.mint && c.mint !== MINT.toBase58()) return 0;
      return Math.max(1, (c ? c.goal - c.raised : m.goalUsd));
    });
    const total = need.reduce((a, b) => a + b, 0);
    let rest = due;
    return eligible.map((m, i) => {
      const last = need.map((n, j) => (n > 0 ? j : -1)).filter((j) => j >= 0).at(-1);
      const auto = !need[i] ? 0 : i === last ? Math.round(rest * 100) / 100 : Math.floor((due * need[i]) / total * 100) / 100;
      rest -= auto;
      return { campaign: m.id, amount: custom[m.id] ?? auto };
    });
  }, [eligible, state, due, custom]);
  const zakatTotal = Math.round(plan.reduce((t, p) => t + p.amount, 0) * 100) / 100;

  async function run(key: string, f: () => Promise<void>) {
    setBusy(key);
    setMsg(null);
    try {
      await f();
    } catch (e) {
      setMsg({ ok: false, text: programError(e) });
    } finally {
      setBusy(null);
    }
  }

  const signRecord = (kind: "start" | "check") => run(kind, async () => {
    const { record, memo } = await api<{ record: object; memo: string }>({ action: "prepare", kind, wallet: w, madhhab, balance, nisab, demo: kind === "start" && demo, person: ph });
    const sig = await sendMemo(connection, wallet, memo);
    const nv = await api<View>({ action: "commit", record, sig });
    setV(nv);
    setMsg({ ok: !nv.ended || kind === "start", text: kind === "start" ? "Hawl started. The record is signed in your wallet on Solana." : nv.ended ? nv.ended.reason : "Checkpoint signed. Your hawl continues.", sig });
  });

  const pay = () => run("pay", async () => {
    if (!publicKey) return setVisible(true);
    const splits: Split[] = [...plan.filter((p) => p.amount > 0).map((p) => ({ ...p, kind: "zakat" as const })), ...(sadaqah.amount > 0 && sadaqah.campaign ? [{ ...sadaqah, kind: "sadaqah" as const }] : [])];
    const { record, memo } = await api<{ record: object; memo: string }>({ action: "prepare", kind: "pay", wallet: w, balance, nisab, splits, niyyah, person: ph, onBehalf: forOther ? onBehalf : undefined });
    const tx = await buildDonateTx(connection, publicKey, plan.filter((p) => p.amount > 0).map((p) => ({ campaignId: p.campaign, amount: p.amount })), KIND.zakat);
    if (sadaqah.amount > 0 && sadaqah.campaign) {
      const t2 = await buildDonateTx(connection, publicKey, [{ campaignId: sadaqah.campaign, amount: sadaqah.amount }], KIND.gift);
      tx.add(...t2.instructions.slice(1));
    }
    tx.add(memoIx(publicKey, memo));
    const problem = await preflight(connection, tx, publicKey, zakatTotal + (sadaqah.amount || 0));
    if (problem) throw new Error(problem.reason + (problem.faucet ? " Use “Get test dollars” on the home page first." : ""));
    const sig = await sendTransaction(tx, connection);
    await confirmTx(connection, sig);
    const nv = await api<View>({ action: "commit", record, sig });
    setV(nv);
    setNiyyah(false);
    refresh();
    refreshChain();
    setMsg({ ok: true, text: `Zakat of ${usd(zakatTotal, 2)} paid in one signature, with your year ${nv.receipts.at(-1)?.year} receipt on chain. Your next hawl starts now.`, sig });
  });

  const useDemoWealth = () => {
    // Silver nisab keeps the demo zakat small (about $25 of test dollars).
    const sn = Math.round(SILVER_NISAB_G * s * 100) / 100;
    setBasis("silver");
    setDebts(0);
    setOutside(Math.max(0, Math.ceil(sn * 1.25 - (bal ?? 0))));
    setDemo(true);
    setMsg(null);
  };
  const leaveDemo = () => {
    setDemo(false);
    setOutside(0);
    setBasis("gold");
  };
  const fastForward = () => run("ff", async () => {
    setV(await api<View>({ action: "demo-forward", wallet: w, person: ph }));
    setMsg({ ok: true, text: "Demo: the year was fast-forwarded. Zakat is now due; pay it below." });
  });
  const topUp = async () => {
    setTopping(true);
    try {
      const r = await fetch("/api/faucet", { method: "POST", body: JSON.stringify({ wallet: w }) }).then((x) => x.json());
      if (r.error) throw new Error(r.error);
      await confirmTx(connection, r.sig);
      refresh();
      setMsg({ ok: true, text: "500 test dollars (tUSD) added to your wallet.", sig: r.sig });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setTopping(false);
    }
  };
  const short = Math.max(0, Math.round((zakatTotal + (sadaqah.amount || 0) - (bal ?? 0)) * 100) / 100);

  const pct = v?.hawl && left !== null ? 100 - (left / v.hawlSecs) * 100 : 0;
  const fmt = (sec: number) => (sec > 86400 ? `${Math.ceil(sec / 86400)} days` : sec > 60 ? `${Math.floor(sec / 60)}m ${sec % 60}s` : `${sec}s`);

  return (
    <>
      <div className="section-title page-hero">
        <div>
          <h1 style={{ fontSize: 30 }}>Nisab, hawl and a receipt on chain</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 720 }}>
            Your hawl starts, continues and ends with records you sign in your own wallet. When the year is complete, one signature pays 2.5% across eligible campaigns as zakat, which the WhiteDon program keeps apart from ordinary gifts.
          </p>
        </div>
        <Link className="btn white" href="/zakat/calculator">Calculator</Link>
      </div>
      {v && v.hawlSecs < 86400 && <div className="testnet-banner"><Glyph name="forward" size={13} /> Demo fast mode: a lunar year (hawl) lasts {v.hawlSecs} seconds here so you can try the whole cycle. In production it is 354 days.</div>}

      <ZakatWallets onChange={setWallets} person={person} />

      {!publicKey ? (
        <div className="card pad row between wrap"><span>Connect your wallet to start your hawl. The calculator works without one.</span><button className="btn" onClick={() => setVisible(true)}>Connect wallet</button></div>
      ) : (
        <div className="c-grid" style={{ marginTop: 0 }}>
          <div className="grid" style={{ gap: 16 }}>
            <section className="card pad grid" style={{ gap: 10 }}>
              <h2 style={{ fontSize: 19 }}>2. Your wealth and nisab</h2>
              <div className="row between"><span>My wallets (real money, step 1)</span><b>{usd(wallets.real, 2)}</b></div>
              {wallets.includeTest && wallets.test > 0 && <div className="row between"><span>My wallets on devnet (test money)</span><b>{usd(wallets.test, 2)}</b></div>}
              <div className="row between">
                <span>Test dollars in this connected wallet <span className="note">(pays the zakat){connectedListed ? " · already counted in step 1" : wallets.includeTest ? "" : " · not counted: test money is off"}</span></span>
                <b>{usd(bal ?? 0, 2)}</b>
              </div>
              <label className="row between" style={{ gap: 16 }}><span>Other assets: cash, gold, exchanges, Bitcoin ($)</span><input className="input" style={{ maxWidth: 150 }} type="number" min={0} value={outside} onChange={(e) => setOutside(Math.max(0, Number(e.target.value)))} /></label>
              <label className="row between" style={{ gap: 16 }}><span>Debts due now ($)</span><input className="input" style={{ maxWidth: 150 }} type="number" min={0} value={debts} onChange={(e) => setDebts(Math.max(0, Number(e.target.value)))} /></label>
              <div className="row wrap" style={{ gap: 8 }}>
                <button className={"btn sm " + (basis === "gold" ? "" : "ghost")} onClick={() => setBasis("gold")}>Gold nisab ({GOLD_NISAB_G} g)</button>
                <button className={"btn sm " + (basis === "silver" ? "" : "ghost")} onClick={() => setBasis("silver")}>Silver nisab ({SILVER_NISAB_G} g)</button>
              </div>
              <div className="kpis">
                <div><span className="note">Net wealth</span><b>{usd(balance, 2)}</b></div>
                <div><span className="note">Nisab ({basis})</span><b>{usd(nisab, 2)}</b></div>
                <div><span className="note">2.5% due</span><b style={{ color: due ? "var(--brand)" : undefined }}>{usd(due, 2)}</b></div>
              </div>
              <div className="note">Prices from {priceSource(prices?.gold)}. Amounts are declared by you; this is an estimate, not a fatwa.</div>
              {demo && (
                <div className="verdict fair row between wrap" style={{ gap: 8 }}>
                  <span><b>Demo wealth</b>: {usd(outside, 2)} of declared test assets, silver nisab. Not real money; it only lets you try the whole cycle.</span>
                  <button className="btn ghost sm" onClick={leaveDemo}>Use my real numbers</button>
                </div>
              )}
            </section>

            <section className="card pad grid" style={{ gap: 10 }}>
              <h2 style={{ fontSize: 19 }}>3. Madhhab and hawl</h2>
              <div className="madhhab-rules">
                {MADHHAB.map((m) => (
                  <div key={m.key} className={(madhhab === m.key ? "on" : "") + (v?.hawl ? " locked" : "")} role="radio" aria-checked={madhhab === m.key} tabIndex={0} style={{ cursor: v?.hawl ? "not-allowed" : "pointer" }}
                    onClick={() => !v?.hawl && setMadhhab(m.key)} onKeyDown={(e) => { if (!v?.hawl && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); setMadhhab(m.key); } }}>
                    <b>{m.name}{madhhab === m.key ? " ✓" : ""}</b><span>{m.rule}</span>
                  </div>
                ))}
                {v?.hawl ? <div className="note">The madhhab is fixed while this hawl runs.</div> : <div className="note">Your choice is saved in this browser and written into the signed hawl record.</div>}
              </div>
              {v?.ended && <div className="verdict hold">{v.ended.reason}</div>}
              {!v?.hawl ? (
                !nisab ? (
                  <div className="note">Loading today's gold and silver prices…</div>
                ) : balance < nisab ? (
                  <div className="grid" style={{ gap: 8 }}>
                    <div className="verdict hold">Below nisab: your net wealth here is {usd(balance, 2)} and today's {basis} nisab is {usd(nisab, 2)}, so no hawl starts and no zakat is due. Sadaqah is always welcome.</div>
                    <div className="row wrap" style={{ gap: 8 }}>
                      <Link className="btn ghost sm" href="/zakat/calculator">Use my assets (calculator) →</Link>
                      <button className="btn sm" onClick={useDemoWealth}>Try with demo wealth</button>
                    </div>
                    <div className="note">The calculator brings your declared assets (gold, cash, savings…) here. Demo wealth fills in labelled test numbers so you can try hawl → zakat due → pay → receipt in a minute.</div>
                  </div>
                ) : (
                  <button className="btn" style={{ justifySelf: "start" }} disabled={busy !== null} onClick={() => signRecord("start")}>
                    {busy === "start" ? "Waiting for your wallet…" : `Start my ${demo ? "demo " : ""}hawl (sign)`}
                  </button>
                )
              ) : (
                <div className="row wrap" style={{ gap: 16, alignItems: "center" }}>
                  <div className="ar-gauge" style={{ ["--p" as string]: `${pct}%`, width: 86, height: 86 }}><b>{complete ? "✓" : `${Math.round(pct)}%`}</b><small>hawl</small></div>
                  <div className="grid" style={{ gap: 4 }}>
                    <b>{complete ? "Hawl complete: zakat is due" : `${fmt(left ?? 0)} left`}</b>
                    <span className="note">Started {new Date(v.hawl.startedAt * 1000).toLocaleString()} · <a className="x" href={explorer("tx", v.hawl.startTx)} target="_blank" rel="noreferrer">signed ↗</a> · {v.hawl.checks.length} checkpoint{v.hawl.checks.length === 1 ? "" : "s"}</span>
                    {!complete && (
                      <div className="row wrap" style={{ gap: 8 }}>
                        <button className="btn ghost sm" disabled={busy !== null} onClick={() => signRecord("check")}>{busy === "check" ? "Signing…" : "Record a checkpoint (sign)"}</button>
                        {v.hawl.demo && <button className="btn sm" disabled={busy !== null} onClick={fastForward}>{busy === "ff" ? "…" : <><Glyph name="forward" size={13} /> Fast-forward a year (demo)</>}</button>}
                      </div>
                    )}
                    {v.hawl.demo && <span className="chip" style={{ justifySelf: "start" }}>demo hawl</span>}
                  </div>
                </div>
              )}
            </section>

            <section className="card pad grid" style={{ gap: 10, opacity: complete ? 1 : 0.6 }}>
              <h2 style={{ fontSize: 19 }}>4. Pay zakat</h2>
              <div className="note">Suggested split (a rule, not AI): your {usd(due, 2)} is shared by what each eligible sample campaign still needs. Change any amount.</div>
              {plan.map((p) => (
                <label key={p.campaign} className="row between" style={{ gap: 12 }}>
                  <span>{metaById(p.campaign)?.title} <span className="chip ok">zakat-eligible</span>{isUsdc(state?.campaigns.find((c) => c.id === p.campaign)?.mint) && <span className="chip"> takes USDC</span>}</span>
                  <input className="input" style={{ maxWidth: 130 }} type="number" min={0} step={0.01} value={p.amount} onChange={(e) => setCustom({ ...custom, [p.campaign]: Math.max(0, Number(e.target.value)) })} />
                </label>
              ))}
              <div className="row between wrap" style={{ gap: 8 }}>
                <span className="note">Optional sadaqah to</span>
                <select className="input" style={{ maxWidth: 260 }} value={sadaqah.campaign} onChange={(e) => setSadaqah({ ...sadaqah, campaign: Number(e.target.value) })}>
                  <option value={0}>none</option>
                  {others.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
                </select>
                <input className="input" style={{ maxWidth: 110 }} type="number" min={0} value={sadaqah.amount} onChange={(e) => setSadaqah({ ...sadaqah, amount: Math.max(0, Number(e.target.value)) })} />
              </div>
              <label className={"niyyah " + (niyyah ? "on" : "")}>
                <span className="row" style={{ gap: 8 }}><input type="checkbox" checked={niyyah} onChange={(e) => setNiyyah(e.target.checked)} /> <b>{forOther ? `Niyyah: I intend this payment as ${name}'s zakat` : "Niyyah: I intend this payment as my zakat"}</b></span>
                <span className="note">Zakat needs the intention. WhiteDon passes it to the campaigns as your agent (wakalah); the receipt records that you confirmed it.</span>
              </label>
              {forOther && (
                <label className={"niyyah " + (onBehalf ? "on" : "")}>
                  <span className="row" style={{ gap: 8 }}><input type="checkbox" checked={onBehalf} onChange={(e) => setOnBehalf(e.target.checked)} /> <b>On behalf of {name}: I give this with their permission and intention (niyyah)</b></span>
                  <span className="note">{WAKALAH_NOTE} The receipt holds only an anonymous code for {name}; the name stays in this browser.</span>
                </label>
              )}
              <button className="btn" disabled={!complete || !niyyah || (forOther && !onBehalf) || busy !== null || zakatTotal <= 0} onClick={pay}>
                {busy === "pay" ? "Waiting for your wallet…" : `Pay ${usd(zakatTotal + (sadaqah.amount || 0), 2)} in one signature`}
              </button>
              <div className="note">Devnet demo: you pay in test dollars on Solana devnet, which have no real value.</div>
              {!complete && <div className="note">Available when your hawl is complete{v?.hawl?.demo ? " (or fast-forward the demo year above)" : ""}.</div>}
              {complete && short > 0 && (
                <div className="row between wrap" style={{ gap: 8 }}>
                  <span className="note">Your wallet holds {usd(bal ?? 0, 2)} test dollars, {usd(short, 2)} short of this payment.</span>
                  <button className="btn ghost sm" disabled={topping} onClick={topUp}>{topping ? "Sending…" : "Get 500 test dollars"}</button>
                </div>
              )}
            </section>
            {msg && <div className={`verdict ${msg.ok ? "fair" : "hold"}`}>{msg.text} {msg.sig && <a className="x" href={explorer("tx", msg.sig)} target="_blank" rel="noreferrer">View tx ↗</a>}</div>}
          </div>

          <aside className="card pad grid" style={{ gap: 8, alignContent: "start" }}>
            <h3 style={{ fontSize: 16 }}>Zakat receipts</h3>
            {!v?.receipts.length && <div className="note">No zakat paid from this wallet yet.</div>}
            {v?.receipts.slice().reverse().map((r) => (
              <div key={r.tx} className="li">
                <div>
                  <b>Year {r.year}: {usd(r.zakat, 2)} zakat</b>{r.sadaqah ? ` + ${usd(r.sadaqah, 2)} sadaqah` : ""}
                  <div className="note">{r.splits.length} campaigns · {MADHHAB.find((m) => m.key === r.madhhab)?.name} · <Link className="x" href={"/track/" + r.tx}>track</Link> · <a className="x" href={explorer("tx", r.tx)} target="_blank" rel="noreferrer">tx ↗</a></div>
                </div>
                <button className="linkish x note" onClick={async () => {
                  const { downloadReceipt } = await import("@/lib/receiptPdf");
                  await downloadReceipt({ kind: "zakat", amount: r.zakat + r.sadaqah, donor: w, tx: r.tx, madhhab: MADHHAB.find((m) => m.key === r.madhhab)?.name, year: { label: `Zakat year ${r.year}`, zakat: r.zakat, sadaqah: r.sadaqah, splits: r.splits.length }, at: r.at });
                }}><Glyph name="download" size={13} /> PDF</button>
              </div>
            ))}
            <div className="note">Zakat goes only to disaster relief and scholarships; the program rejects zakat for other campaigns.</div>
          </aside>
        </div>
      )}
    </>
  );
}
