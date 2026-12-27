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
import QuietToggle from "@/components/QuietToggle";
import { markQuiet } from "@/lib/quiet";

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
      <div className="row wrap" role="tablist" style={{ gap: 8, marginBottom: 12, alignItems: "center" }}>
        <button role="tab" aria-selected={!demoMode} className={"btn" + (demoMode ? " ghost" : "")} onClick={() => setDemoMode(false)}>My zakat</button>
        <button role="tab" aria-selected={demoMode} className={"btn" + (demoMode ? "" : " ghost")} onClick={() => setDemoMode(true)}>Try it with test money (demo)</button>
        <span className="note">{demoMode ? "Demo: a separate practice year in test money. Your real records are not touched." : "Not ready to pay for real? Try the whole cycle in demo first."}</span>
      </div>
      {!demoMode && (
        <details className="card pad" style={{ marginBottom: 12 }} open={person !== ME}>
          <summary className="note">More options: paying zakat for someone else (family)?</summary>
          <PeopleBar />
        </details>
      )}
      {people && hash !== null && (demoMode
        ? <PersonWallet key="demo" person={ME} personHash="demo" name="Me (demo)" demoTrack onDemo={setDemoMode} />
        : <PersonWallet key={person} person={person} personHash={hash} name={personName(people, person)} onDemo={setDemoMode} />)}
    </>
  );
}

function PersonWallet({ person, personHash: ph, name, demoTrack = false, onDemo }: { person: string; personHash?: string; name: string; demoTrack?: boolean; onDemo?: (on: boolean) => void }) {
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
  const [quiet, setQuiet] = useState(false);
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
  // demo mode counts labelled demo wealth, not the test dollars that pay it (so a top-up does not move the figure)
  const includeTest = wallets.includeTest || (demo && !demoTrack);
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
    let quietNote = "";
    if (quiet) {
      try {
        if (!wallet.signMessage) throw new Error("this wallet cannot sign messages");
        await markQuiet(sig, publicKey.toBase58(), wallet.signMessage);
        quietNote = " Given quietly: WhiteDon will not show your wallet or the amounts (they stay public on Solana).";
      } catch (e) {
        quietNote = ` The payment is made, but it could not be marked as quiet: ${(e as Error).message}`;
      }
    }
    refresh();
    refreshChain();
    setCustom({});
    setMsg({ ok: true, text: `Zakat of ${usd(zakatTotal, 2)} paid in one signature and checked against the donation records on Solana. Left for this period: ${usd(nv.period.remaining, 2)}. Start the next period yourself when it begins.${quietNote}`, sig });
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
  const endsOn = v?.hawl ? new Date((v.hawl.startedAt + v.hawlSecs) * 1000).toLocaleDateString() : "";
  const signIn = async () => { setBusy("signin"); try { await sess.signIn(); } catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setBusy(null); } };
  const go = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  const tryDemo = () => { onDemo?.(true); window.scrollTo({ top: 0, behavior: "smooth" }); };
  const paidAll = !!v?.hawl && complete && paidPeriod > 0 && remaining <= 0;
  // one line that always says what to do now, with the one button that does it
  type Next = { text: string; button?: string; act?: () => void; href?: string };
  const next: Next = !publicKey ? { text: "Connect your wallet.", button: "Connect wallet", act: () => setVisible(true) }
    : !sess.active ? { text: "Sign in with your wallet (free, no transaction). Your zakat records stay private.", button: busy === "signin" ? "Waiting for your wallet…" : "Sign in", act: signIn }
    : !chosen ? { text: "Choose a nisab method in step 2.", button: "Go to step 2", act: () => go("nisab") }
    : !v?.hawl && nisab > 0 && balance < nisab ? (demoTrack ? { text: "Adding demo wealth…" } : { text: `Below nisab (${usd(balance, 2)} of ${usd(nisab, 2)}), so no zakat is due. You can still try the cycle with test money.`, button: "Try it in demo", act: tryDemo })
    : !v?.hawl && !madhhab ? { text: "Choose your madhhab in step 3.", button: "Go to step 3", act: () => go("hawl") }
    : !v?.hawl ? { text: `Start your ${demoTrack ? "demo " : ""}hawl: one signature in your wallet, no money moves.`, button: busy === "start" ? "Waiting for your wallet…" : `Start my ${demo ? "demo " : ""}hawl`, act: () => signRecord("start") }
    : !complete && v.hawl.demo ? { text: "Your demo hawl is running. Skip to the end of the year.", button: busy === "ff" ? "…" : "Fast-forward a year (demo)", act: fastForward }
    : !complete ? { text: `Your hawl ends in ${fmt(left ?? 0)} (${endsOn}); you pay then. Want to see the payment now?`, button: "Try it in demo", act: tryDemo }
    : !paidAll && short > 0 ? { text: `Zakat due: ${usd(remaining, 2)}. Your wallet needs test dollars first (${usd(short, 2)} short).`, button: topping ? "Sending…" : "Get 500 test dollars", act: topUp }
    : !paidAll ? { text: `Zakat due: ${usd(remaining, 2)}. Tick the niyyah box and pay in step 4.`, button: "Go to step 4", act: () => go("pay") }
    : { text: "Paid for this period. Your statement is ready.", button: "Open my statement", href: "/zakat/statement" };
  const steps = [
    { label: "Wallet", done: !!publicKey && sess.active },
    { label: "Nisab", done: chosen && (!!v?.hawl || balance >= nisab) },
    { label: "Hawl", done: complete },
    { label: "Pay", done: paidAll },
    { label: "Statement", done: false },
  ];

  return (
    <>
      <div className="section-title page-hero">
        <div>
          <h1 style={{ fontSize: 30 }}>{demoTrack ? "Pay my zakat · demo" : "Pay my zakat"}</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 720 }}>Five steps. The box below always says what to do next.</p>
        </div>
        <Link className="btn white" href="/zakat/calculator">Calculator</Link>
      </div>
      <div className="row wrap" style={{ gap: 6, marginBottom: 10 }} aria-label="Steps">
        {steps.map((s, i) => <span key={s.label} className={"chip" + (s.done ? " ok" : "")}>{s.done ? "✓" : i + 1} {s.label}</span>)}
      </div>
      <div className="verdict fair row between wrap" role="status" style={{ gap: 10, marginBottom: 14, fontSize: 16 }}>
        <span><b>Next:</b> {next.text}</span>
        {next.href ? <Link className="btn" href={next.href}>{next.button}</Link> : next.button && next.act ? <button className="btn" disabled={busy !== null && busy !== "signin"} onClick={next.act}>{next.button}</button> : null}
      </div>
      {v?.hawl?.demo && <div className="testnet-banner"><Glyph name="forward" size={13} /> Demo fast mode: a lunar year (hawl) lasts {v.hawlSecs} seconds here so you can try the whole cycle. A real period runs a lunar year (354 days).</div>}
      {msg && <div className={`verdict ${msg.ok ? "fair" : "hold"}`} style={{ marginBottom: 14 }}>{msg.text} {msg.sig && <a className="x" href={explorer("tx", msg.sig)} target="_blank" rel="noreferrer">View tx ↗</a>}</div>}
      {!demoTrack && <ZakatWallets onChange={setWallets} person={person} />}

      {!publicKey ? (
        <div className="card pad note">Connect your wallet to start (the calculator works without one).</div>
      ) : !sess.active ? (
        <div className="card pad row between wrap"><span>Your zakat records are private: sign in with this wallet to see them (free).</span><button className="btn ghost" disabled={busy !== null} onClick={signIn}>{busy === "signin" ? "Waiting for your wallet…" : "Sign in with this wallet"}</button></div>
      ) : (
        <div className="c-grid" style={{ marginTop: 0 }}>
          <div className="grid" style={{ gap: 16 }}>
            <section id="nisab" className="card pad grid" style={{ gap: 10, scrollMarginTop: 90 }}>
              <h2 style={{ fontSize: 19 }}>2. Nisab</h2>
              <div className="row wrap" style={{ gap: 8 }}>
                {NISAB_METHODS.map((m) => <button key={m.basis} className={"btn sm " + (chosen && basis === m.basis ? "" : "ghost")} onClick={() => setBasis(m.basis)} title={m.source}>{m.label}</button>)}
              </div>
              {!chosen && <div className="verdict hold">Choose a nisab method: it is your choice (or your scholar&apos;s); WhiteDon does not make it.</div>}
              <details>
                <summary className="note">How your wealth is counted</summary>
              <div className="grid" style={{ gap: 8, marginTop: 8 }}>
              <div className="row between"><span>My wallets (real money, step 1)</span><b>{usd(wallets.real, 2)}</b></div>
              {wallets.includeTest && wallets.test > 0 && <div className="row between"><span>My wallets on devnet (test money)</span><b>{usd(wallets.test, 2)}</b></div>}
              <div className="row between">
                <span>Test dollars in this connected wallet <span className="note">(pays the zakat){connectedListed ? " · already counted in step 1" : wallets.includeTest ? "" : " · not counted: test money is off"}</span></span>
                <b>{usd(bal ?? 0, 2)}</b>
              </div>
              <div className="row between"><span>Cash, gold and other assets <Link className="x note" href="/zakat/calculator#assets">edit in the calculator</Link></span><b>{usd(usdOf(manualCents), 2)}</b></div>
              <div className="row between"><span>Debts due now</span><b>−{usd(usdOf(calc?.debts ?? 0), 2)}</b></div>
              {!includeTest && (bal ?? 0) > 0 && <div className="note">Test money is not counted as wealth (turn it on in step 1, or use demo).</div>}
              <div className="note">Prices from {priceSource(prices?.gold)}. Amounts are declared by you; this is an estimate, not a fatwa.</div>
              </div>
              </details>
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

              {blocked && <div className="verdict hold">A shared wallet is counted for two people, or its parts add up to more than it holds. Fix it in step 1: until then there is no final figure and paying is off.</div>}
              {demo && (
                <div className="verdict fair row between wrap" style={{ gap: 8 }}>
                  <span><b>Demo wealth</b>: {usd(demoAssets, 2)} of labelled test assets added, with your nisab method ({methodOf(basis).label}). Not real money; it only lets you try the whole cycle.</span>
                  {!demoTrack && <button className="btn ghost sm" onClick={leaveDemo}>Use my real numbers</button>}
                </div>
              )}
            </section>

            <section id="hawl" className="card pad grid" style={{ gap: 10, scrollMarginTop: 90 }}>
              <h2 style={{ fontSize: 19 }}>3. Madhhab and hawl</h2>
              {v?.hawl ? <div className="note">Madhhab: <b>{MADHHAB.find((m) => m.key === v.hawl!.madhhab)?.name}</b> (fixed while this hawl runs).</div> : <div className="madhhab-rules">
                {MADHHAB.map((m) => (
                  <div key={m.key} className={(madhhab === m.key ? "on" : "") + (v?.hawl ? " locked" : "")} role="radio" aria-checked={madhhab === m.key} tabIndex={0} style={{ cursor: v?.hawl ? "not-allowed" : "pointer" }}
                    onClick={() => !v?.hawl && setMadhhab(m.key)} onKeyDown={(e) => { if (!v?.hawl && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); setMadhhab(m.key); } }}>
                    <b>{m.name}{madhhab === m.key ? " ✓" : ""}</b><span>{m.rule}</span>
                  </div>
                ))}
                {madhhab ? <div className="note">Saved in this browser and written into the signed hawl record.</div> : <div className="verdict hold">Choose your madhhab: WhiteDon does not choose it for you.</div>}
              </div>}
              {v?.ended && <div className="verdict hold">{v.ended.reason}</div>}
              {!v?.hawl ? (
                !nisab ? (
                  <div className="note">Loading today's gold and silver prices…</div>
                ) : balance < nisab ? (
                  <div className="grid" style={{ gap: 8 }}>
                    <div className="verdict hold">Below nisab ({usd(balance, 2)} of {usd(nisab, 2)}): no hawl starts and no zakat is due. Sadaqah is always welcome.</div>
                    {!demoTrack && (
                      <div className="row wrap" style={{ gap: 8 }}>
                        <button className="btn" onClick={tryDemo}>Try it in demo</button>
                        <Link className="btn ghost sm" href="/zakat/calculator">Add my assets (calculator) →</Link>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="grid" style={{ gap: 8 }}>
                    <button className="btn" style={{ justifySelf: "start" }} disabled={busy !== null || blocked || !chosen || !madhhab} onClick={() => signRecord("start")}>
                      {busy === "start" ? "Waiting for your wallet…" : `Start my ${demo ? "demo " : ""}hawl (sign)`}
                    </button>
                    {!demo && (
                      <details>
                        <summary className="note">More options: my usual zakat date</summary>
                        <label className="row wrap" style={{ gap: 8, marginTop: 8 }}>
                          <span className="note">My period started on (within the last year)</span>
                          <input className="input" style={{ maxWidth: 180 }} type="date" value={startDate} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setStartDate(e.target.value)} aria-label="Period start date" />
                        </label>
                      </details>
                    )}
                  </div>
                )
              ) : (
                <div className="row wrap" style={{ gap: 16, alignItems: "center" }}>
                  <div className="ar-gauge" style={{ ["--p" as string]: `${pct}%`, width: 86, height: 86 }}><b>{complete ? "✓" : `${Math.round(pct)}%`}</b><small>hawl</small></div>
                  <div className="grid" style={{ gap: 4 }}>
                    <b>{complete ? "Hawl complete: zakat is due" : `${fmt(left ?? 0)} left · ends ${endsOn}`}</b>
                    {v.hawl.demo && <span className="chip" style={{ justifySelf: "start" }}>demo hawl</span>}
                    {!complete && (v.hawl.demo
                      ? <button className="btn" style={{ justifySelf: "start" }} disabled={busy !== null} onClick={fastForward}>{busy === "ff" ? "…" : <><Glyph name="forward" size={13} /> Fast-forward a year (demo)</>}</button>
                      : <div className="row wrap" style={{ gap: 8, alignItems: "center" }}><span className="note">You pay when it ends.</span><button className="btn sm" onClick={tryDemo}>Try the payment now in demo</button></div>)}
                    <details>
                      <summary className="note">More options</summary>
                      <div className="grid" style={{ gap: 6, marginTop: 6 }}>
                        <span className="note">{v.hawl.declaredStart ? "Your date: " : "Started "}{new Date(v.hawl.startedAt * 1000).toLocaleString()} · <a className="x" href={explorer("tx", v.hawl.startTx)} target="_blank" rel="noreferrer">signed ↗</a> · {v.hawl.checks.length} checkpoint{v.hawl.checks.length === 1 ? "" : "s"}</span>
                        {!complete && <button className="btn ghost sm" style={{ justifySelf: "start" }} disabled={busy !== null} onClick={() => signRecord("check")}>{busy === "check" ? "Signing…" : "Record a checkpoint (sign)"}</button>}
                        {!v.hawl.demo && (
                          <button className="linkish note" style={{ justifySelf: "start" }} onClick={() => {
                            const a = document.createElement("a");
                            a.href = URL.createObjectURL(new Blob([periodReminder(new Date((v.hawl!.startedAt + v.hawlSecs) * 1000), name, location.origin + "/zakat/wallet")], { type: "text/calendar" }));
                            a.download = "zakat-period-end.ics";
                            a.click();
                          }}>Add the end of this period to my calendar (a file; WhiteDon sends nothing)</button>
                        )}
                      </div>
                    </details>
                    {complete && (
                      <button className="btn ghost sm" style={{ justifySelf: "start" }} disabled={busy !== null || blocked || !chosen || !madhhab || balance < nisab} onClick={() => signRecord("start")}>
                        {busy === "start" ? "Waiting for your wallet…" : remaining > 0 ? "Close this period and start the next (sign)" : "Start the next period (sign)"}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </section>

            <section id="pay" className="card pad grid" style={{ gap: 10, scrollMarginTop: 90 }}>
              <h2 style={{ fontSize: 19 }}>4. Pay zakat</h2>
              {!complete ? (
                <div className="verdict hold row between wrap" style={{ gap: 8 }}>
                  <span>{!v?.hawl ? "Locked: start your hawl in step 3 first." : v.hawl.demo ? "Locked until the demo year ends." : `Locked until your hawl ends (${endsOn}).`}</span>
                  {v?.hawl?.demo ? <button className="btn sm" disabled={busy !== null} onClick={fastForward}>Fast-forward a year (demo)</button> : v?.hawl && !demoTrack ? <button className="btn sm" onClick={tryDemo}>Try it in demo</button> : null}
                </div>
              ) : paidAll ? (
                <div className="verdict fair row between wrap" style={{ gap: 8 }}>
                  <span>Paid for this period ✓</span>
                  <Link className="btn sm" href="/zakat/statement">Open my statement</Link>
                </div>
              ) : (<>
              <div className="note">Suggested split (a rule, not AI): the {usd(remaining, 2)} left for this period is shared by what each eligible campaign still needs. Change any amount.</div>
              {plan.map((p) => (
                <label key={p.campaign} className="row between" style={{ gap: 12 }}>
                  <span>{metaById(p.campaign)?.title} <span className="chip ok">zakat category</span> <span className="chip">{isPublicId(p.campaign) ? "sample campaign" : "charity campaign"}</span>{(() => { const rv = reviews.filter((r) => r.campaign === p.campaign).sort((a, b) => b.at - a.at)[0]; return rv ? <span className="chip" title={`${rv.method} · policy: ${rv.policy}`}>reviewed by {rv.reviewer}{rv.expert ? ` with ${rv.expert.name}` : ", no expert review"}</span> : <span className="chip warn">no eligibility review recorded</span>; })()}{isUsdc(state?.campaigns.find((c) => c.id === p.campaign)?.mint) && <span className="chip"> takes USDC</span>}</span>
                  <input className="input" style={{ maxWidth: 130 }} type="number" min={0} step={0.01} value={p.amount} onChange={(e) => setCustom({ ...custom, [p.campaign]: Math.max(0, Number(e.target.value)) })} />
                </label>
              ))}
              <details>
                <summary className="note">More options: add sadaqah</summary>
                <div style={{ marginTop: 8 }}>
              <div className="row between wrap" style={{ gap: 8 }}>
                <span className="note">Optional sadaqah to</span>
                <select className="input" style={{ maxWidth: 260 }} value={sadaqah.campaign} onChange={(e) => setSadaqah({ ...sadaqah, campaign: Number(e.target.value) })}>
                  <option value={0}>none</option>
                  {others.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
                </select>
                <input className="input" style={{ maxWidth: 110 }} type="number" min={0} value={sadaqah.amount} onChange={(e) => setSadaqah({ ...sadaqah, amount: Math.max(0, Number(e.target.value)) })} />
              </div>
                </div>
              </details>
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
              <QuietToggle on={quiet} set={setQuiet} />
              <button className="btn" disabled={!complete || !niyyah || (forOther && !onBehalf) || busy !== null || zakatTotal <= 0 || blocked || !chosen} onClick={pay}>
                {busy === "pay" ? "Waiting for your wallet…" : `Pay ${usd(zakatTotal + (sadaqah.amount || 0), 2)} in one signature`}
              </button>
              <div className="note">Devnet: you pay in test dollars, which have no real value.</div>
              {complete && short > 0 && (
                <div className="row between wrap" style={{ gap: 8 }}>
                  <span className="note">Your wallet holds {usd(bal ?? 0, 2)} test dollars, {usd(short, 2)} short of this payment.</span>
                  <button className="btn ghost sm" disabled={topping} onClick={topUp}>{topping ? "Sending…" : "Get 500 test dollars"}</button>
                </div>
              )}
              </>)}
              {v?.hawl && !demoTrack && (
                <details className="grid" style={{ gap: 8 }}>
                  <summary className="note">More options: paid outside WhiteDon (mosque, bank)? Declare it</summary>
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
            </section>
          </div>

          <aside className="card pad grid" style={{ gap: 8, alignContent: "start" }}>
            <h3 style={{ fontSize: 16 }}>5. Receipts and statement</h3>
            <Link className="btn sm" style={{ justifySelf: "start" }} href="/zakat/statement">Open my yearly statement</Link>
            {!v?.receipts.length && <div className="note">No zakat paid from this wallet yet.</div>}
            {v?.receipts.slice().reverse().map((r) => (
              <div key={r.tx} className="li">
                <div>
                  <b>Period {r.year}: {usd(r.zakat, 2)} zakat</b>{r.sadaqah ? ` + ${usd(r.sadaqah, 2)} sadaqah` : ""} <span className={"chip " + (r.declared ? "" : r.splits.every((x) => x.donation) ? "ok" : "")}>{r.declared ? "declared" : r.splits.every((x) => x.donation) ? "verified" : "needs review"}</span>{r.demo && <span className="chip warn">demo</span>}
                  <div className="note">{r.declared ? `paid outside WhiteDon${r.note ? " · " + r.note : ""}` : `${r.splits.length} campaign${r.splits.length === 1 ? "" : "s"}`} · {MADHHAB.find((m) => m.key === r.madhhab)?.name}{r.onBehalf ? ` · on behalf of ${name} (your statement of permission)` : ""} · <a className="x" href={explorer("tx", r.tx)} target="_blank" rel="noreferrer">tx ↗</a></div>
                </div>
                <button className="linkish x note" onClick={async () => {
                  const { downloadReceipt } = await import("@/lib/receiptPdf");
                  await downloadReceipt({ kind: "zakat", amount: r.zakat + r.sadaqah, donor: w, tx: r.tx, madhhab: MADHHAB.find((m) => m.key === r.madhhab)?.name, year: { label: `${r.demo ? "DEMO · " : ""}Zakat year ${r.year}`, zakat: r.zakat, sadaqah: r.sadaqah, splits: r.splits.length }, at: r.at });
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
