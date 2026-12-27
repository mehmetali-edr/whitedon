"use client";
// Zakat wallet: nisab from a live gold/silver price, the hawl tracked with records the donor signs
// in their own wallet, then one signature that pays zakat (kind 1, which the program only accepts
// for eligible campaigns) across campaigns, plus optional sadaqah, with the yearly receipt memo in
// the same transaction.
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { CAMPAIGNS, metaById } from "@/lib/catalog";
import { canTakeGifts } from "@/lib/orgTypes";
import { isPublicId } from "@/lib/publicTotals";
import { MINT, confirmTx, ended, explorer, isUsdc, usd } from "@/lib/chain";
import { KIND, buildDonateTx, preflight } from "@/lib/donate";
import { programError } from "@/lib/errors";
import { memoIx } from "@/lib/memo";
import { sendMemo } from "@/lib/walletMemo";
import { useChain, refreshChain } from "@/lib/useChain";
import { useSession } from "@/lib/useSession";
import { useOrgs } from "@/lib/useOrgs";
import { useTokenBalance } from "@/components/WalletCard";
import { priceSource, useMetals } from "@/components/ZakatCalculator";
import type { Madhhab, Split, ZakatState } from "@/lib/hawl";
import { Glyph } from "@/components/Glyph";
import ZakatWallets, { NO_WALLETS, type WalletSum } from "@/components/ZakatWallets";
import { ASSETS_KEY, NISAB_METHODS, calcZakat, cents, methodOf, readSaved, remainingOf, usdOf, type Basis, type Saved } from "@/lib/zakatCalc";
import PeopleBar, { usePeople } from "@/components/People";
import { ME, WAKALAH_NOTE, personHash, personKey, personName } from "@/lib/people";
import { periodReminder } from "@/lib/backup";
import type { Review } from "@/lib/zakatReport";

/** Mirrors the program's rule: zakat only reaches these categories (disaster relief, scholarships). */
const ELIGIBLE = [0, 5];
const MADHHAB: { key: Madhhab; name: string; rule: string }[] = [
  { key: "hanafi", name: "Hanafi", rule: "Only the start and the end of the year count. Dipping below nisab in between does not stop the hawl; losing everything does." },
  { key: "shafii", name: "Shafi'i", rule: "Wealth must stay at or above nisab the whole year. A checkpoint below nisab stops the hawl." },
  { key: "hanbali", name: "Hanbali", rule: "Like Shafi'i: falling below nisab during the year stops the hawl." },
];
type View = ZakatState & { hawlSecs: number; secondsLeft: number | null; complete: boolean; period: { estimate: number; verified: number; declared: number; remaining: number } };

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
  // Demo mode: a separate demo period for this wallet (fast-forward allowed); the real records are not touched
  const [demoMode, setDemoModeRaw] = useState(false);
  useEffect(() => { setDemoModeRaw(sessionStorage.getItem("whitedon-zakat-demo") === "1"); }, []);
  const setDemoMode = (on: boolean) => { setDemoModeRaw(on); sessionStorage.setItem("whitedon-zakat-demo", on ? "1" : "0"); };
  useEffect(() => {
    if (!people) return;
    setHash(null);
    personHash(people.salt, person).then(setHash);
  }, [people, person]);
  return (
    <>
      <div className={"card pad row between wrap" + (demoMode ? " verdict fair" : "")} style={{ gap: 10, marginBottom: 12 }}>
        <span>
          <b>Demo mode {demoMode ? "is on" : "is off"}</b>
          {demoMode
            ? <>: a separate demo period with labelled demo wealth, and a “Fast-forward a year (demo)” button so you can pay right away in test dollars. Your real period and receipts are not touched; turn demo mode off to see them again.</>
            : <>: your real period runs a full lunar year. To try paying now, turn on demo mode (a separate demo period; your real records stay as they are).</>}
        </span>
        <button className={"btn sm" + (demoMode ? " ghost" : "")} onClick={() => setDemoMode(!demoMode)}>{demoMode ? "Turn demo mode off" : "Turn on demo mode"}</button>
      </div>
      {!demoMode && <PeopleBar />}
      {people && hash !== null && (demoMode
        ? <PersonWallet key="demo" person={ME} personHash="demo" name="Me (demo)" demoTrack />
        : <PersonWallet key={person} person={person} personHash={hash} name={personName(people, person)} />)}
    </>
  );
}

function PersonWallet({ person, personHash: ph, name, demoTrack = false }: { person: string; personHash?: string; name: string; demoTrack?: boolean }) {
  const forOther = person !== ME;
  const [onBehalf, setOnBehalf] = useState(false);
  const { connection } = useConnection();
  const wallet = useWallet();
  const { publicKey, sendTransaction } = wallet;
  const { setVisible } = useWalletModal();
  const { bal, refresh } = useTokenBalance();
  const { state } = useChain();
  const orgs = useOrgs();
  const prices = useMetals();
  const [wallets, setWallets] = useState<WalletSum>(NO_WALLETS);
  // the same per-person list as the calculator (read from this browser, never from the link)
  const [saved, setSaved] = useState<Saved | null>(null);
  useEffect(() => { setSaved(readSaved(localStorage.getItem(personKey(ASSETS_KEY, person)))); }, [person]);
  const basis: Basis = saved?.basis ?? "gold";
  // the person (or their scholar) picks the nisab method; WhiteDon picks none
  const chosen = !!saved?.chosen;
  const setBasis = (b: Basis) => {
    if (!saved) return;
    const n = { ...saved, basis: b, chosen: true };
    setSaved(n);
    localStorage.setItem(personKey(ASSETS_KEY, person), JSON.stringify(n));
  };
  const [demoAssets, setDemoAssets] = useState(0);
  const [startDate, setStartDate] = useState("");
  const [declared, setDeclared] = useState({ amount: 0, note: "", niyyah: false });
  // no school is pre-selected: the person (or their scholar) picks it
  const [madhhab, setMadhhabState] = useState<Madhhab | null>(null);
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
  const sess = useSession(); // zakat records are private: only the signed-in owner reads them
  const load = useCallback(async () => {
    if (!w || !sess.active) return setV(null);
    const r = await fetch("/api/zakat?wallet=" + w + (ph ? "&person=" + ph : ""), { cache: "no-store" });
    if (r.ok) setV(await r.json());
  }, [w, ph, sess.active]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => { if (v?.hawl) setMadhhabState(v.hawl.madhhab); }, [v?.hawl]);

  const g = prices?.gold.usdPerGram ?? 0, s = prices?.silver.usdPerGram ?? 0;
  // The connected wallet pays (test dollars on devnet). It counts toward nisab once: not again when
  // its address is also in "My wallets", and only while test money is counted (or in demo mode).
  const connectedListed = !!publicKey && wallets.entries.includes("devnet:" + publicKey.toBase58());
  const includeTest = wallets.includeTest || demo;
  // Someone else's zakat: their money is in their own wallets (step 1), not in the payer's.
  const connectedPart = !forOther && !connectedListed ? bal ?? 0 : 0;
  // one calculation for both screens (lib/zakatCalc), in cents
  const calc = saved ? calcZakat({ manual: saved.v, goldUsdPerG: g, silverUsdPerG: s, basis, walletsReal: wallets.real, walletsTest: wallets.test, connectedTest: connectedPart, includeTest, demo: demo ? demoAssets : 0, priceSource: prices?.gold.source, unpriced: wallets.unpriced }) : null;
  const manualCents = calc ? calc.rows.filter((r) => !["wallets", "walletsTest", "connected", "demo"].includes(r.key)).reduce((t, r) => t + r.cents, 0) : 0;
  const nisab = usdOf(calc?.nisab ?? 0);
  const balance = usdOf(calc?.net ?? 0);
  const due = usdOf(calc?.due ?? 0);
  const blocked = wallets.conflicts > 0;
  const left = v?.hawl ? Math.max(0, v.hawl.startedAt + v.hawlSecs - Math.floor(now / 1000)) : null;
  const complete = left === 0;
  // this period: the estimate, what was paid (verified through WhiteDon, or declared), what is left
  const [reviews, setReviews] = useState<Review[]>([]);
  useEffect(() => { fetch("/api/zakat-review", { cache: "no-store" }).then((r) => r.json()).then((j) => setReviews(j.reviews ?? [])).catch(() => {}); }, []);
  const paidPeriod = (v?.period.verified ?? 0) + (v?.period.declared ?? 0);
  // once a payment or declaration is recorded, the period keeps the estimate it was made with:
  // paying from the wallet lowers its balance, and that must not move what was due
  const fixed = (v?.period.estimate ?? 0) > 0 ? v!.period.estimate : null;
  const periodDue = fixed ?? due;
  const remaining = usdOf(remainingOf(cents(periodDue), cents(paidPeriod)));

  // open = on chain, not closed or past its deadline, and run by a verified organization: the
  // showcase samples and campaigns that charities opened themselves, each labelled as such
  const open = (m: { id: number; org: string }) => {
    const c = state?.campaigns.find((x) => x.id === m.id);
    return !!c && !ended(c) && canTakeGifts(orgs?.orgs, m.org);
  };
  // Zakat goes only to a campaign whose charity recorded an eligibility review (who it serves, how,
  // under which policy); the on-chain category alone is not enough. The sample campaigns have no
  // review record: they stay payable in this devnet demo with test money and say so on screen.
  const reviewed = (id: number) => reviews.some((r) => r.campaign === id);
  const eligible = CAMPAIGNS.filter((m) => ELIGIBLE.includes(m.category) && open(m) && (reviewed(m.id) || isPublicId(m.id)));
  const others = CAMPAIGNS.filter((m) => !ELIGIBLE.includes(m.category) && open(m));
  // Rule-based suggestion (explained on screen, not AI): split by what each campaign still needs.
  const plan = useMemo(() => {
    const need = eligible.map((m) => {
      const c = state?.campaigns.find((x) => x.id === m.id);
      if (c?.mint && c.mint !== MINT.toBase58()) return 0;
      return Math.max(1, (c ? c.goal - c.raised : m.goalUsd));
    });
    const total = need.reduce((a, b) => a + b, 0);
    let rest = remaining;
    return eligible.map((m, i) => {
      const last = need.map((n, j) => (n > 0 ? j : -1)).filter((j) => j >= 0).at(-1);
      const auto = !need[i] ? 0 : i === last ? Math.round(rest * 100) / 100 : Math.floor((remaining * need[i]) / total * 100) / 100;
      rest -= auto;
      return { campaign: m.id, amount: custom[m.id] ?? auto };
    });
  }, [eligible, state, remaining, custom]);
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
    const startAt = kind === "start" && !demo && startDate ? Math.floor(new Date(startDate + "T00:00:00").getTime() / 1000) : undefined;
    const { record, memo } = await api<{ record: object; memo: string }>({ action: "prepare", kind, wallet: w, madhhab: madhhab ?? undefined, balance, nisab, demo: kind === "start" && demo, person: ph, startAt });
    const sig = await sendMemo(connection, wallet, memo);
    const nv = await api<View>({ action: "commit", record, sig });
    setV(nv);
    setMsg({ ok: !nv.ended || kind === "start", text: kind === "start" ? "Hawl started. The record is signed in your wallet on Solana." : nv.ended ? nv.ended.reason : "Checkpoint signed. Your hawl continues.", sig });
  });

  const pay = () => run("pay", async () => {
    if (!publicKey) return setVisible(true);
    const splits: Split[] = [...plan.filter((p) => p.amount > 0).map((p) => ({ ...p, kind: "zakat" as const })), ...(sadaqah.amount > 0 && sadaqah.campaign ? [{ ...sadaqah, kind: "sadaqah" as const }] : [])];
    if (blocked) throw new Error("Fix the shared wallet in step 1 first.");
    const { record, memo } = await api<{ record: object; memo: string }>({ action: "prepare", kind: "pay", wallet: w, balance, nisab, splits, niyyah, person: ph, onBehalf: forOther ? onBehalf : undefined, estimate: periodDue });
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
    setCustom({});
    setMsg({ ok: true, text: `Zakat of ${usd(zakatTotal, 2)} paid in one signature and checked against the donation records on Solana. Left for this period: ${usd(nv.period.remaining, 2)}. Start the next period yourself when it begins.`, sig });
  });

  const declare = () => run("declare", async () => {
    const { record, memo } = await api<{ record: object; memo: string }>({ action: "prepare", kind: "declare", wallet: w, balance, nisab, amount: declared.amount, note: declared.note, niyyah: declared.niyyah, person: ph, onBehalf: forOther ? onBehalf : undefined, estimate: periodDue });
    const sig = await sendMemo(connection, wallet, memo);
    const nv = await api<View>({ action: "commit", record, sig });
    setV(nv);
    setDeclared({ amount: 0, note: "", niyyah: false });
    setMsg({ ok: true, text: `Recorded as declared (paid outside WhiteDon): ${usd(nv.receipts.at(-1)?.zakat ?? 0, 2)}. Left for this period: ${usd(nv.period.remaining, 2)}.`, sig });
  });

  const useDemoWealth = () => {
    // labelled test assets that lift the wealth a quarter above the nisab the person chose (WhiteDon
    // does not switch their method); the demo zakat is then paid in test dollars
    if (!chosen || !nisab) return;
    setDemoAssets(Math.max(0, Math.ceil(nisab * 1.25 - (balance - demoAssets))));
    setDemo(true);
    setMsg(null);
  };
  // demo mode: labelled demo wealth goes in as soon as a nisab method is chosen
  useEffect(() => { if (demoTrack && !demo && chosen && nisab > 0 && !v?.hawl) useDemoWealth(); }, [demoTrack, chosen, nisab, v?.hawl]); // eslint-disable-line react-hooks/exhaustive-deps
  const leaveDemo = () => {
    setDemo(false);
    setDemoAssets(0);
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
      {v?.hawl?.demo && <div className="testnet-banner"><Glyph name="forward" size={13} /> Demo fast mode: a lunar year (hawl) lasts {v.hawlSecs} seconds here so you can try the whole cycle. A real period runs a lunar year (354 days).</div>}

      <ZakatWallets onChange={setWallets} person={person} />

      {!publicKey ? (
        <div className="card pad row between wrap"><span>Connect your wallet to start your hawl. The calculator works without one.</span><button className="btn" onClick={() => setVisible(true)}>Connect wallet</button></div>
      ) : !sess.active ? (
        <div className="card pad row between wrap"><span>Your zakat records (wealth, school, receipts) are private. Sign in with this wallet to see and add them; signing in costs nothing.</span><button className="btn" disabled={busy !== null} onClick={async () => { setBusy("signin"); try { await sess.signIn(); } catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setBusy(null); } }}>{busy === "signin" ? "Waiting for your wallet…" : "Sign in with this wallet"}</button></div>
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
              <div className="row between"><span>Cash, gold and other assets <Link className="x note" href="/zakat/calculator#assets">edit in the calculator</Link></span><b>{usd(usdOf(manualCents), 2)}</b></div>
              <div className="row between"><span>Debts due now</span><b>−{usd(usdOf(calc?.debts ?? 0), 2)}</b></div>
              {!includeTest && (bal ?? 0) > 0 && <div className="note">Test money is not counted as wealth (turn it on in step 1, or use demo wealth).</div>}
              <div className="row wrap" style={{ gap: 8 }}>
                {NISAB_METHODS.map((m) => <button key={m.basis} className={"btn sm " + (chosen && basis === m.basis ? "" : "ghost")} onClick={() => setBasis(m.basis)} title={m.source}>{m.label}</button>)}
              </div>
              {!chosen && <div className="verdict hold">Choose a nisab method first: it is your choice (or your scholar&apos;s), and WhiteDon does not make it. Until then no period starts and nothing is paid.</div>}
              {calc?.nisabReview && <div className="verdict hold">Needs review: no live gold or silver price, so the nisab is not reliable right now.</div>}
              {!!calc?.review.length && <div className="note">Needs review, not counted: {calc.review.map((r) => r.label + (r.note ? ` (${r.note})` : "")).join("; ")}.</div>}
              <div className="kpis">
                <div><span className="note">Net wealth</span><b>{usd(balance, 2)}</b></div>
                <div><span className="note">Nisab ({chosen ? `${methodOf(basis).label}: ${methodOf(basis).source}` : "choose a method"})</span><b>{usd(nisab, 2)}</b></div>
                <div><span className="note">{fixed ? "This period's estimate (kept from the first payment)" : "2.5% estimate"}</span><b style={{ color: periodDue ? "var(--brand)" : undefined }}>{usd(periodDue, 2)}</b>{fixed && Math.abs(fixed - due) >= 0.01 && <span className="note">today&apos;s figure: {usd(due, 2)}</span>}</div>
              </div>
              {v?.hawl && (
                <div className="kpis">
                  <div><span className="note">Paid this period · verified on Solana</span><b>{usd(v.period.verified, 2)}</b></div>
                  <div><span className="note">Declared · paid outside WhiteDon</span><b>{usd(v.period.declared, 2)}</b></div>
                  <div><span className="note">Left to pay</span><b style={{ color: remaining ? "var(--brand)" : undefined }}>{usd(remaining, 2)}</b></div>
                </div>
              )}
              {!demo && !v?.hawl && chosen && nisab > 0 && balance < nisab && (
                <div className="verdict hold row between wrap" style={{ gap: 8 }}>
                  <span>Below nisab ({usd(balance, 2)} of {usd(nisab, 2)}), so no zakat is due. To try the whole cycle anyway, <b>Try with demo wealth</b> adds labelled test assets just above your nisab (no real money), and you pay the demo zakat in test dollars.</span>
                  <button className="btn sm" onClick={useDemoWealth}>Try with demo wealth</button>
                </div>
              )}
              {blocked && <div className="verdict hold">A shared wallet is counted for two people, or its parts add up to more than it holds. Fix it in step 1: until then there is no final figure and paying is off.</div>}
              <div className="note">Prices from {priceSource(prices?.gold)}. Amounts are declared by you; this is an estimate, not a fatwa.</div>
              {demo && (
                <div className="verdict fair row between wrap" style={{ gap: 8 }}>
                  <span><b>Demo wealth</b>: {usd(demoAssets, 2)} of labelled test assets added, with your nisab method ({methodOf(basis).label}). Not real money; it only lets you try the whole cycle.</span>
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
                {v?.hawl ? <div className="note">The madhhab is fixed while this hawl runs.</div> : madhhab ? <div className="note">Your choice is saved in this browser and written into the signed hawl record.</div> : <div className="verdict hold">Choose your school first: WhiteDon does not choose it for you.</div>}
              </div>
              {v?.ended && <div className="verdict hold">{v.ended.reason}</div>}
              {!v?.hawl ? (
                !nisab ? (
                  <div className="note">Loading today's gold and silver prices…</div>
                ) : balance < nisab ? (
                  <div className="grid" style={{ gap: 8 }}>
                    <div className="verdict hold">Below nisab: your net wealth here is {usd(balance, 2)} and today's nisab ({methodOf(basis).label}) is {usd(nisab, 2)}, so no hawl starts and no zakat is due. Sadaqah is always welcome.</div>
                    <div className="row wrap" style={{ gap: 8 }}>
                      <Link className="btn ghost sm" href="/zakat/calculator">Use my assets (calculator) →</Link>
                      <button className="btn sm" disabled={!chosen} title={chosen ? undefined : "Choose a nisab method first"} onClick={useDemoWealth}>Try with demo wealth</button>
                    </div>
                    <div className="note">The calculator brings your declared assets (gold, cash, savings…) here. Demo wealth fills in labelled test numbers so you can try hawl → zakat due → pay → receipt in a minute.</div>
                  </div>
                ) : (
                  <div className="grid" style={{ gap: 8 }}>
                    {!demo && (
                      <label className="row wrap" style={{ gap: 8 }}>
                        <span className="note">My period started on (optional: your usual zakat date, within the last year)</span>
                        <input className="input" style={{ maxWidth: 180 }} type="date" value={startDate} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setStartDate(e.target.value)} aria-label="Period start date" />
                      </label>
                    )}
                    <button className="btn" style={{ justifySelf: "start" }} disabled={busy !== null || blocked || !chosen || !madhhab} onClick={() => signRecord("start")}>
                      {busy === "start" ? "Waiting for your wallet…" : `Start my ${demo ? "demo " : ""}hawl (sign)`}
                    </button>
                  </div>
                )
              ) : (
                <div className="row wrap" style={{ gap: 16, alignItems: "center" }}>
                  <div className="ar-gauge" style={{ ["--p" as string]: `${pct}%`, width: 86, height: 86 }}><b>{complete ? "✓" : `${Math.round(pct)}%`}</b><small>hawl</small></div>
                  <div className="grid" style={{ gap: 4 }}>
                    <b>{complete ? "Hawl complete: zakat is due" : `${fmt(left ?? 0)} left`}</b>
                    <span className="note">{v.hawl.declaredStart ? "Your date: " : "Started "}{new Date(v.hawl.startedAt * 1000).toLocaleString()} · <a className="x" href={explorer("tx", v.hawl.startTx)} target="_blank" rel="noreferrer">signed ↗</a> · {v.hawl.checks.length} checkpoint{v.hawl.checks.length === 1 ? "" : "s"}</span>
                    {!v.hawl.demo && (
                      <span className="note">
                        Reminder, only if you want one:{" "}
                        <button className="linkish note" onClick={() => {
                          const a = document.createElement("a");
                          a.href = URL.createObjectURL(new Blob([periodReminder(new Date((v.hawl!.startedAt + v.hawlSecs) * 1000), name, location.origin + "/zakat/wallet")], { type: "text/calendar" }));
                          a.download = "zakat-period-end.ics";
                          a.click();
                        }}>add the end of this period to my calendar</button>{" "}(a file for your calendar app; WhiteDon sends nothing).
                      </span>
                    )}
                    {!complete && (
                      <div className="row wrap" style={{ gap: 8 }}>
                        <button className="btn ghost sm" disabled={busy !== null} onClick={() => signRecord("check")}>{busy === "check" ? "Signing…" : "Record a checkpoint (sign)"}</button>
                        {v.hawl.demo && <button className="btn sm" disabled={busy !== null} onClick={fastForward}>{busy === "ff" ? "…" : <><Glyph name="forward" size={13} /> Fast-forward a year (demo)</>}</button>}
                      </div>
                    )}
                    {v.hawl.demo && <span className="chip" style={{ justifySelf: "start" }}>demo hawl</span>}
                    {complete && (
                      <button className="btn ghost sm" style={{ justifySelf: "start" }} disabled={busy !== null || blocked || !chosen || !madhhab || balance < nisab} onClick={() => signRecord("start")}>
                        {busy === "start" ? "Waiting for your wallet…" : remaining > 0 ? "Close this period and start the next (sign)" : "Start the next period (sign)"}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </section>

            <section className="card pad grid" style={{ gap: 10, opacity: complete ? 1 : 0.6 }}>
              <h2 style={{ fontSize: 19 }}>4. Pay zakat</h2>
              <div className="note">Suggested split (a rule, not AI): the {usd(remaining, 2)} left for this period is shared by what each eligible campaign still needs. Change any amount.</div>
              {plan.map((p) => (
                <label key={p.campaign} className="row between" style={{ gap: 12 }}>
                  <span>{metaById(p.campaign)?.title} <span className="chip ok">zakat category</span> <span className="chip">{isPublicId(p.campaign) ? "sample campaign" : "charity campaign"}</span>{(() => { const rv = reviews.filter((r) => r.campaign === p.campaign).sort((a, b) => b.at - a.at)[0]; return rv ? <span className="chip" title={`${rv.method} · policy: ${rv.policy}`}>reviewed by {rv.reviewer}{rv.expert ? ` with ${rv.expert.name}` : ", no expert review"}</span> : <span className="chip warn">no eligibility review recorded</span>; })()}{isUsdc(state?.campaigns.find((c) => c.id === p.campaign)?.mint) && <span className="chip"> takes USDC</span>}</span>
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
              <div className="verdict hold" role="note">
                <b>Public on Solana:</b> this payment&apos;s amount, your wallet address, the campaigns and the word “zakat” are visible to anyone, for good.
                Zakat is 2.5% of wealth, so the amount lets others estimate your wealth (for example, $250 of zakat suggests about $10,000).
                Your name, your wealth figures and the people you pay for are not on chain.
              </div>
              <button className="btn" disabled={!complete || !niyyah || (forOther && !onBehalf) || busy !== null || zakatTotal <= 0 || blocked || !chosen} onClick={pay}>
                {busy === "pay" ? "Waiting for your wallet…" : `Pay ${usd(zakatTotal + (sadaqah.amount || 0), 2)} in one signature`}
              </button>
              <div className="note">Devnet demo: you pay in test dollars on Solana devnet, which have no real value.</div>
              {v?.hawl && (
                <details className="grid" style={{ gap: 8 }}>
                  <summary className="note">Paid outside WhiteDon (mosque, bank, another charity)? Declare it</summary>
                  <div className="row wrap" style={{ gap: 8, marginTop: 8 }}>
                    <input className="input" style={{ maxWidth: 130 }} type="number" min={0} step={0.01} value={declared.amount} onChange={(e) => setDeclared({ ...declared, amount: Math.max(0, Number(e.target.value)) })} aria-label="Amount paid outside" />
                    <input className="input" style={{ maxWidth: 240 }} placeholder="Where (optional, e.g. local mosque)" value={declared.note} onChange={(e) => setDeclared({ ...declared, note: e.target.value.slice(0, 80) })} aria-label="Where it was paid" />
                  </div>
                  <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={declared.niyyah} onChange={(e) => setDeclared({ ...declared, niyyah: e.target.checked })} /> <span className="note">I paid this as {forOther ? `${name}'s` : "my"} zakat for this period</span></label>
                  {forOther && !onBehalf && <span className="note">Tick the "on behalf of {name}" box above first.</span>}
                  <button className="btn ghost sm" style={{ justifySelf: "start" }} disabled={busy !== null || declared.amount <= 0 || !declared.niyyah || (forOther && !onBehalf)} onClick={declare}>{busy === "declare" ? "Waiting for your wallet…" : "Record it as declared (sign)"}</button>
                  <span className="note">Declared payments are signed by your wallet but not checked against a donation record; they are labelled “declared” everywhere.</span>
                </details>
              )}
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
                  <b>Period {r.year}: {usd(r.zakat, 2)} zakat</b>{r.sadaqah ? ` + ${usd(r.sadaqah, 2)} sadaqah` : ""} <span className={"chip " + (r.declared ? "" : r.splits.every((x) => x.donation) ? "ok" : "")}>{r.declared ? "declared" : r.splits.every((x) => x.donation) ? "verified" : "needs review"}</span>
                  <div className="note">{r.declared ? `paid outside WhiteDon${r.note ? " · " + r.note : ""}` : `${r.splits.length} campaign${r.splits.length === 1 ? "" : "s"}`} · {MADHHAB.find((m) => m.key === r.madhhab)?.name}{r.onBehalf ? ` · on behalf of ${name} (your statement of permission)` : ""} · <a className="x" href={explorer("tx", r.tx)} target="_blank" rel="noreferrer">tx ↗</a></div>
                </div>
                <button className="linkish x note" onClick={async () => {
                  const { downloadReceipt } = await import("@/lib/receiptPdf");
                  await downloadReceipt({ kind: "zakat", amount: r.zakat + r.sadaqah, donor: w, tx: r.tx, madhhab: MADHHAB.find((m) => m.key === r.madhhab)?.name, year: { label: `Zakat year ${r.year}`, zakat: r.zakat, sadaqah: r.sadaqah, splits: r.splits.length }, at: r.at });
                }}><Glyph name="download" size={13} /> PDF</button>
              </div>
            ))}
            <div className="note">Zakat goes only to campaigns whose charity recorded an eligibility review (the devnet samples are labelled as having none); the program also refuses zakat for causes outside disaster relief and scholarships.</div>
          </aside>
        </div>
      )}
    </>
  );
}
