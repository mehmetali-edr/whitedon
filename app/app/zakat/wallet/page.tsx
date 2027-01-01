"use client";
// Zakat wallet: nisab from a live gold/silver price, the hawl tracked with records the donor signs
// in their own wallet, then one signature that pays zakat (kind 1, which the program only accepts
// for eligible campaigns) across campaigns, plus optional sadaqah, with the yearly receipt memo in
// the same transaction.
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { IconCalc, IconWallet } from "@/components/Icons";
import Link from "next/link";
import ZakatPayLink from "@/components/ZakatPayLink";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { CAMPAIGNS, metaById } from "@/lib/catalog";
import { canTakeGifts } from "@/lib/orgTypes";
import { isPublicId } from "@/lib/publicTotals";
import { MINT, PROGRAM_ID, USDC_MINT, confirmTx, ended, explorer, isUsdc, tokenName, usd } from "@/lib/chain";
import { buildPlanTx, preflight } from "@/lib/donate";
import { allocate, autoReason, buildPlan, centsToUsd, parseCents, planGifts, planSplits, remainingNeed } from "@/lib/zakatAllocation";
import { stateOf } from "@/lib/metalPricing";
import { programError } from "@/lib/errors";
import { memoIx } from "@/lib/memo";
import { sendMemo } from "@/lib/walletMemo";
import { useChain, refreshChain } from "@/lib/useChain";
import { useSession } from "@/lib/useSession";
import { useOrgs } from "@/lib/useOrgs";
import { useTokenBalance } from "@/components/WalletCard";
import { PriceStatus, resultText, useMetals } from "@/components/ZakatCalculator";
import type { Madhhab, ZakatState } from "@/lib/hawl";
import { Glyph } from "@/components/Glyph";
import ZakatWallets, { NO_WALLETS, type WalletSum } from "@/components/ZakatWallets";
import { ASSETS_KEY, NISAB_METHODS, calcZakat, cents, methodOf, readSaved, remainingOf, usdOf, type Basis, type Saved } from "@/lib/zakatCalc";
import PeopleBar, { usePeople } from "@/components/People";
import { ME, WAKALAH_NOTE, personHash, personKey, personName } from "@/lib/people";
import { ZAKAT_REFUND_NOTE } from "@/lib/zakatLabel";
import { periodReminder } from "@/lib/backup";
import type { Review } from "@/lib/zakatReport";
import QuietToggle from "@/components/QuietToggle";
import { markQuiet } from "@/lib/quiet";
import CardPayButton from "@/components/CardPayButton";
import { checkpointBlock, endsHawl } from "@/lib/checkpoint";
import { PENDING_TEXT, askPending, clearPending, pendingKey, readPending, savePending, type Pending } from "@/lib/zakatPending";

/** Mirrors the program's rule: zakat only reaches these categories (disaster relief, scholarships). */
const ELIGIBLE = [0, 5];
const MADHHAB: { key: Madhhab; name: string; rule: string }[] = [
  { key: "hanafi", name: "Hanafi", rule: "Only the start and the end of the year count. Dipping below nisab in between does not stop the hawl; losing everything does." },
  { key: "shafii", name: "Shafi'i", rule: "Wealth must stay at or above nisab the whole year. A checkpoint below nisab stops the hawl." },
  { key: "hanbali", name: "Hanbali", rule: "Like Shafi'i: falling below nisab during the year stops the hawl." },
];
type Sums = { estimate: number; verified: number; declared: number; remaining: number };
/** guest: card or Aani test payments counted toward the practice period (R02), with their corrections */
type View = ZakatState & { guest?: { paidCents: number; correctedCents: number; netCents: number }; hawlSecs: number; secondsLeft: number | null; complete: boolean; period: Sums; history?: (Sums & { n: number; period: string; startedAt: number; closedAt?: number; current: boolean; demo: boolean })[] };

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
  const { publicKey } = useWallet();
  const [panel, setPanel] = useState("wallets");
  const wk = publicKey?.toBase58() ?? "none";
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
    <div className="z-calc zw">
      {people && hash !== null && (demoMode
        ? <PersonWallet panel={panel} setPanel={setPanel} key={"demo:" + wk} person={ME} personHash="demo" name="Me (demo)" demoTrack onDemo={setDemoMode} />
        : <PersonWallet panel={panel} setPanel={setPanel} key={person + ":" + wk} person={person} personHash={hash} name={personName(people, person)} onDemo={setDemoMode} />)}
    </div>
  );
}

function PersonWallet({ panel, setPanel, person, personHash: ph, name, demoTrack = false, onDemo }: { panel: string; setPanel: (id: string) => void; person: string; personHash?: string; name: string; demoTrack?: boolean; onDemo?: (on: boolean) => void }) {
  const forOther = person !== ME;
  const [onBehalf, setOnBehalf] = useState(false);
  const { connection } = useConnection();
  const wallet = useWallet();
  const { publicKey, sendTransaction } = wallet;
  const { setVisible } = useWalletModal();
  const { bal, refresh } = useTokenBalance();
  const { bal: usdcBal, refresh: refreshUsdc } = useTokenBalance(USDC_MINT.toBase58());
  const { state } = useChain();
  const orgs = useOrgs();
  // the demo may fill a missing price with a labelled demo price; the personal track never does
  const prices = useMetals({ demo: demoTrack });
  // demo mode keeps its own list, nisab method and madhhab in this browser: nothing it does touches the person's
  const slot = demoTrack ? "demo" : person;
  const MADHHAB_KEY = demoTrack ? "whitedon-madhhab:demo" : "whitedon-madhhab";
  const [wallets, setWallets] = useState<WalletSum>(NO_WALLETS);
  // the same per-person list as the calculator (read from this browser, never from the link)
  const [saved, setSaved] = useState<Saved | null>(null);
  useEffect(() => { setSaved(readSaved(localStorage.getItem(personKey(ASSETS_KEY, slot)))); }, [slot]);
  const basis: Basis = saved?.basis ?? "gold";
  // the person (or their scholar) picks the nisab method; WhiteDon picks none
  const chosen = !!saved?.chosen;
  const setBasis = (b: Basis) => {
    if (!saved) return;
    const n = { ...saved, basis: b, chosen: true };
    setSaved(n);
    localStorage.setItem(personKey(ASSETS_KEY, slot), JSON.stringify(n));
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
    const m = localStorage.getItem(MADHHAB_KEY);
    if (m === "hanafi" || m === "shafii" || m === "hanbali") setMadhhabState(m);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const setMadhhab = (m: Madhhab) => {
    setMadhhabState(m);
    localStorage.setItem(MADHHAB_KEY, m);
  };
  const [v, setV] = useState<View | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; sig?: string } | null>(null);
  const [niyyah, setNiyyah] = useState(false);
  const [quiet, setQuiet] = useState(false);
  // what the person typed, as typed (validated by the payment plan)
  const [custom, setCustom] = useState<Record<number, string>>({});
  const [sadaqah, setSadaqah] = useState<{ campaign: number; amount: string }>({ campaign: 0, amount: "" });
  const [overpayOk, setOverpayOk] = useState(false);
  // a checkpoint that would end the year asks once more first
  const [endAsk, setEndAsk] = useState(false);

  const w = publicKey?.toBase58() ?? "";
  // one signed payment at a time: kept until Solana and the receipt settle it (shared with /zakat/pay)
  const program = PROGRAM_ID.toBase58();
  const [pending, setPending] = useState<Pending | null>(null);
  // its receipt could not be saved although it landed: the person may put it aside, knowing it is paid
  const [unsaved, setUnsaved] = useState("");
  useEffect(() => {
    const look = () => setPending(readPending(localStorage, w, program));
    look();
    const on = (e: StorageEvent) => { if (e.key === null || e.key === pendingKey(w, program)) look(); };
    window.addEventListener("storage", on);
    return () => window.removeEventListener("storage", on);
  }, [w, program]);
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
  const goldState = prices ? stateOf(prices.gold) : "loading", silverState = prices ? stateOf(prices.silver) : "loading";
  // The connected wallet pays (test dollars on devnet). It counts toward nisab once: not again when
  // its address is also in "My wallets", and only while test money is counted (or in demo mode).
  const connectedListed = !!publicKey && wallets.entries.includes("devnet:" + publicKey.toBase58());
  // demo mode counts labelled demo wealth, not the test dollars that pay it (so a top-up does not move the figure)
  const includeTest = wallets.includeTest || (demo && !demoTrack);
  // Someone else's zakat: their money is in their own wallets (step 1), not in the payer's.
  const connectedPart = !forOther && !connectedListed ? bal ?? 0 : 0;
  // one calculation for both screens (lib/zakatCalc), in cents
  const calc = saved ? calcZakat({ manual: saved.v, goldUsdPerG: g, silverUsdPerG: s, basis, walletsReal: wallets.real, walletsTest: wallets.test, connectedTest: connectedPart, includeTest, demo: demo ? demoAssets : 0, goldState, silverState, unpriced: wallets.unpriced }) : null;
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
  const paidPeriod = (v?.period.verified ?? 0) + (v?.period.declared ?? 0) + (v?.guest?.netCents ?? 0) / 100;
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
  // Rule-based suggestion (explained on screen, not AI), lib/zakatAllocation: what is left for the period
  // goes to eligible campaigns by what each still needs, never past its goal, only in a token the wallet
  // holds; amounts the person types stay, and the rest is shared again among the others.
  const mintOf = (id: number) => state?.campaigns.find((x) => x.id === id)?.mint ?? MINT.toBase58();
  const balances: Record<string, number | null> = { [MINT.toBase58()]: bal === null ? null : Math.round(bal * 100), [USDC_MINT.toBase58()]: usdcBal === null ? null : Math.round(usdcBal * 100) };
  const held = new Set(Object.entries(balances).filter(([, v]) => (v ?? 0) > 0).map(([k]) => k));
  const cands = eligible.map((m) => {
    const c = state?.campaigns.find((x) => x.id === m.id);
    const why = c ? autoReason({ id: m.id, mint: c.mint, goal: c.goal, raised: c.raised, open: open(m), zakatCategory: ELIGIBLE.includes(m.category), verifiedOrg: canTakeGifts(orgs?.orgs, m.org), reviewed: reviewed(m.id), sample: isPublicId(m.id) }, demoTrack) : "not on chain";
    return { id: m.id, mint: mintOf(m.id), need: why ? 0 : c ? remainingNeed(c.goal, c.raised) : 0, why };
  });
  const typed = Object.fromEntries(Object.entries(custom).map(([k, v]) => [Number(k), parseCents(v) ?? -1]));
  const alloc = allocate(cents(remaining), cands, typed, held);
  const badInput = Object.values(typed).some((v) => v < 0) || parseCents(sadaqah.amount) === null;
  const plan = buildPlan({
    zakat: alloc.lines.map((l) => ({ campaign: l.campaign, cents: Math.max(0, l.cents), mint: l.mint })),
    sadaqah: { campaign: sadaqah.campaign, cents: parseCents(sadaqah.amount) ?? 0, mint: sadaqah.campaign ? state?.campaigns.find((x) => x.id === sadaqah.campaign)?.mint : undefined },
    remaining: cents(remaining), balances, overpayConfirmed: overpayOk,
  });
  if (badInput) plan.errors.unshift("Amounts must be positive dollars with at most two decimals.");
  const singleCause = plan.lines.length === 1 && plan.lines[0].kind === "zakat" ? metaById(plan.lines[0].campaign) : undefined;
  const zakatTotal = centsToUsd(plan.totalZakat);
  // the estimate can be fixed for the period only from a complete valuation (every price it needs)
  const valuationOk = !!calc?.complete;
  const payBlocked = !fixed && !valuationOk;
  // a checkpoint is signed only from a balance that was really read: a missing one would look like lost wealth
  const checkBlock = checkpointBlock({ ready: !!saved, unread: demoTrack ? 0 : wallets.unread ?? 0, connectedUnread: includeTest && !forOther && !connectedListed && bal === null, complete: !!calc?.complete });
  const checkEnds = !!v?.hawl && endsHawl(v.hawl.madhhab, balance, nisab);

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
    if (kind === "check") {
      if (checkBlock) throw new Error(checkBlock);
      if (checkEnds && !endAsk) return setEndAsk(true);
      setEndAsk(false);
    }
    const startAt = kind === "start" && !demo && startDate ? Math.floor(new Date(startDate + "T00:00:00").getTime() / 1000) : undefined;
    const { record, memo } = await api<{ record: object; memo: string }>({ action: "prepare", kind, wallet: w, madhhab: madhhab ?? undefined, balance, nisab, demo: kind === "start" && demo, person: ph, startAt });
    const sig = await sendMemo(connection, wallet, memo);
    const nv = await api<View>({ action: "commit", record, sig });
    setV(nv);
    setMsg({ ok: !nv.ended || kind === "start", text: kind === "start" ? "Hawl started. The record is signed in your wallet on Solana." : nv.ended ? nv.ended.reason : "Checkpoint signed. Your hawl continues.", sig });
  });

  const pay = () => run("pay", async () => {
    if (!publicKey) return setVisible(true);
    // read again here: another tab may have signed one in the meantime
    const waiting = readPending(localStorage, w, program);
    if (waiting) { setPending(waiting); throw new Error("An earlier payment is still waiting. Check it below before paying again."); }
    if (blocked) throw new Error("Fix the shared wallet in step 1 first.");
    if (plan.errors.length) throw new Error(plan.errors[0]);
    if (payBlocked) throw new Error("Some prices are missing, so the estimate is not complete yet.");
    // the plan is the one source: the record, the transaction and the receipt check all use it
    const splits = planSplits(plan);
    const { record, memo } = await api<{ record: object; memo: string }>({ action: "prepare", kind: "pay", wallet: w, balance, nisab, splits, niyyah, person: ph, onBehalf: forOther ? onBehalf : undefined, estimate: periodDue, basis, prices: { gold: goldState, silver: silverState }, valuation: valuationOk ? "complete" : "incomplete" });
    const tx = await buildPlanTx(connection, publicKey, planGifts(plan));
    tx.add(memoIx(publicKey, memo));
    const problem = await preflight(connection, tx, publicKey, centsToUsd(plan.total));
    if (problem) throw new Error(problem.reason + (problem.faucet ? " Use “Get test dollars” on the home page first." : ""));
    // its own blockhash, so a transaction that can no longer land can be told apart later
    const bh = await connection.getLatestBlockhash();
    tx.recentBlockhash = bh.blockhash;
    tx.lastValidBlockHeight = bh.lastValidBlockHeight;
    const sig = await sendTransaction(tx, connection);
    const p: Pending = { record, sig, label: usd(centsToUsd(plan.total), 2), at: Date.now(), lastValid: bh.lastValidBlockHeight, ...(quiet ? { quiet: true } : {}) };
    savePending(localStorage, w, program, p);
    setPending(p);
    setNiyyah(false);
    try {
      await confirmTx(connection, sig);
    } catch (e) {
      if (/^Transaction failed/.test((e as Error).message)) { clearPending(localStorage, w, program, sig); setPending(null); throw e; }
      throw new Error("Solana has not confirmed this payment yet. It is kept below: check it there before paying again.");
    }
    let nv: View;
    try {
      nv = await api<View>({ action: "commit", record, sig });
    } catch (e) {
      throw new Error(`Paid, but the receipt is not saved yet. Save it below; do not pay again. (${(e as Error).message})`);
    }
    clearPending(localStorage, w, program, sig);
    setPending(null);
    setV(nv);
    const quietNote = quiet ? await quietly(sig) : "";
    refresh();
    refreshUsdc();
    refreshChain();
    setCustom({});
    setSadaqah({ campaign: 0, amount: "" });
    setOverpayOk(false);
    setMsg({ ok: true, text: `Zakat of ${usd(zakatTotal, 2)} paid in one signature and checked against the donation records on Solana. Left for this period: ${usd(nv.period.remaining, 2)}. Start the next period yourself when it begins.${quietNote}`, sig });
  });

  const quietly = async (sig: string) => {
    try {
      if (!publicKey || !wallet.signMessage) throw new Error("this wallet cannot sign messages");
      await markQuiet(sig, publicKey.toBase58(), wallet.signMessage);
      return " Given quietly: WhiteDon will not show your wallet or the amounts (they stay public on Solana).";
    } catch (e) {
      return ` The payment is made, but it could not be marked as quiet: ${(e as Error).message}`;
    }
  };

  /** A payment still waiting: what Solana says, then its receipt. Never a second payment. */
  const settle = (p: Pending) => run("settle", async () => {
    const st = await askPending(p);
    if (st === "unknown") throw new Error(PENDING_TEXT.unknown);
    if (st === "landed" && p.record) await api<View>({ action: "commit", record: p.record, sig: p.sig }).catch((e) => { setUnsaved(p.sig); throw e; });
    clearPending(localStorage, w, program, p.sig);
    setPending(null);
    if (st !== "landed") return setMsg({ ok: false, text: PENDING_TEXT[st] });
    const q = p.quiet ? await quietly(p.sig) : "";
    // the receipt may belong to another person of the list: this person's own view is read again
    await load();
    refresh(); refreshUsdc(); refreshChain();
    setMsg({ ok: true, text: `That payment is on Solana${p.record ? " and its receipt is saved" : ""}.${q}`, sig: p.sig });
  });

  // R02: fixes the period's amount without paying (one signed memo, no receipt), so a payment made on
  // /zakat/pay can count toward the period from its first payment on
  const fixAmount = () => run("fix", async () => {
    const { record, memo } = await api<{ record: object; memo: string }>({ action: "prepare", kind: "fix", wallet: w, balance, nisab, person: ph, estimate: due, basis, prices: { gold: goldState, silver: silverState }, valuation: valuationOk ? "complete" : "incomplete" });
    const sig = await sendMemo(connection, wallet, memo);
    const nv = await api<View>({ action: "commit", record, sig });
    setV(nv);
    setMsg({ ok: true, text: `This period's amount is fixed at ${usd(nv.period.estimate, 2)}. Nothing was paid. Payments here or on the one-time page can now count toward it.`, sig });
  });

  const declare = () => run("declare", async () => {
    const { record, memo } = await api<{ record: object; memo: string }>({ action: "prepare", kind: "declare", wallet: w, balance, nisab, amount: declared.amount, note: declared.note, niyyah: declared.niyyah, person: ph, onBehalf: forOther ? onBehalf : undefined, estimate: periodDue, basis, prices: { gold: goldState, silver: silverState }, valuation: valuationOk ? "complete" : "incomplete" });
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
  // test dollars missing for this plan (the faucet gives tUSD; USDC comes from Circle's faucet)
  const tusdShort = plan.shortfalls.find((x) => x.mint === MINT.toBase58());
  const short = tusdShort ? centsToUsd(Math.max(0, tusdShort.need - (tusdShort.have ?? 0))) : 0;
  const usdcShort = plan.shortfalls.find((x) => x.mint === USDC_MINT.toBase58());

  const pct = v?.hawl && left !== null ? 100 - (left / v.hawlSecs) * 100 : 0;
  const fmt = (sec: number) => (sec > 86400 ? `${Math.ceil(sec / 86400)} days` : sec > 60 ? `${Math.floor(sec / 60)}m ${sec % 60}s` : `${sec}s`);
  const endsOn = v?.hawl ? new Date((v.hawl.startedAt + v.hawlSecs) * 1000).toLocaleDateString() : "";
  const signIn = async () => { setBusy("signin"); try { await sess.signIn(); } catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setBusy(null); } };
  const go = (id: string) => {
    setPanel(id);
    document.getElementById("wallet-progress")?.scrollIntoView({ block: "start" });
  };
  const tryDemo = () => { onDemo?.(true); window.scrollTo({ top: 0, behavior: "smooth" }); };
  const paidAll = !!v?.hawl && complete && paidPeriod > 0 && remaining <= 0;
  // one line that always says what to do now, with the one button that does it
  type Next = { text: string; button?: string; act?: () => void; href?: string };
  const next: Next = !publicKey ? { text: demoTrack ? "Connect a wallet to practice a full zakat year with test money. Your personal records stay separate." : "Track your zakat year, pay eligible campaigns and keep your receipts.", button: "Connect wallet", act: () => setVisible(true) }
    : !sess.active ? { text: "Sign in with your wallet (free, no transaction). Your zakat records stay private.", button: busy === "signin" ? "Waiting for your wallet…" : "Sign in", act: signIn }
    : !chosen ? { text: "Choose a nisab method in step 2.", button: "Go to step 2", act: () => go("nisab") }
    : !v?.hawl && calc?.status === "unknown" ? { text: resultText("unknown") + " Enter the price yourself in step 2, or wait for a live price." }
    : !v?.hawl && nisab > 0 && balance < nisab ? (demoTrack ? { text: "Adding demo wealth…" } : { text: `Below nisab (${usd(balance, 2)} of ${usd(nisab, 2)}), so no zakat is due. You can still try the cycle with test money.`, button: "Try it in demo", act: tryDemo })
    : !v?.hawl && !madhhab ? { text: "Choose your madhhab in step 3.", button: "Go to step 3", act: () => go("hawl") }
    : !v?.hawl ? { text: `Start your ${demoTrack ? "demo " : ""}hawl: one signature in your wallet, no money moves.`, button: busy === "start" ? "Waiting for your wallet…" : `Start my ${demo ? "demo " : ""}hawl`, act: () => signRecord("start") }
    : !complete && v.hawl.demo ? { text: "Your demo hawl is running. Skip to the end of the year.", button: busy === "ff" ? "…" : "Fast-forward a year (demo)", act: fastForward }
    : !complete ? { text: `Your hawl ends in ${fmt(left ?? 0)} (${endsOn}); you pay then. Want to see the payment now?`, button: "Try it in demo", act: tryDemo }
    : !paidAll && short > 0 ? { text: `Zakat due: ${usd(remaining, 2)}. Your wallet needs test dollars first (${usd(short, 2)} short).`, button: topping ? "Sending…" : "Get 500 test dollars", act: topUp }
    : !paidAll && payBlocked ? { text: "A price this estimate needs is missing, so it cannot be fixed as this period's amount yet. Enter the price yourself in step 2, or wait for a live price." }
    : !paidAll ? { text: `Zakat due: ${usd(remaining, 2)}. Tick the niyyah box and pay in step 4.`, button: "Go to step 4", act: () => go("pay") }
    : { text: "Paid for this period. Your statement is ready.", button: "Open my statement", href: "/zakat/statement" };
  const ids = ["wallets", "nisab", "hawl", "pay", "receipts"];
  const unlocked = !!publicKey && sess.active;
  const steps = [
    { label: "Wallet", done: !!publicKey && sess.active },
    { label: "Nisab", done: chosen && (!!v?.hawl || (nisab > 0 && balance >= nisab)) },
    { label: "Hawl", done: complete },
    { label: "Pay", done: paidAll },
    { label: "Statement", done: false },
  ];

  return (
    <>
      <section className="zw-cover">
        <div>
          <h1>{demoTrack ? "Practice wallet" : "Your zakat wallet"}</h1>
          {publicKey && <small>{w.slice(0, 5)}…{w.slice(-5)}{forOther && " · " + name}</small>}
          <p role="status">{next.text}</p>
          <div className="zw-actions">
            {next.href ? <Link className="zw-action" href={next.href}>{next.button}</Link> : next.button && next.act ? (
              <button className="zw-action" disabled={busy !== null} onClick={next.act}>
                {!publicKey && <IconWallet />}{next.button}
              </button>
            ) : null}
            <Link href="/zakat/calculator"><IconCalc /> Calculate zakat</Link>
            {!forOther && !demoTrack && <ZakatPayLink className="zw-card">Give once · Wallet or card</ZakatPayLink>}
          </div>
        </div>
        <img width="460" height="300" alt="" src="/giving/wallet.svg" />
      </section>
      <div className="zw-mode">
        <div className="seg" role="group" aria-label="Zakat mode">
          <button aria-pressed={!demoTrack} onClick={() => onDemo?.(false)}>My zakat</button>
          <button aria-pressed={demoTrack} onClick={() => onDemo?.(true)}>Practice mode</button>
        </div>
        {demoTrack ? <span className="note">Practice records stay separate from your personal zakat.</span> :
          <details open={forOther}>
            <summary>{forOther ? "Paying for " + name : "Paying for someone else?"}</summary>
            <PeopleBar />
          </details>}
      </div>
      <ol className="wallet-progress" id="wallet-progress" aria-label="Zakat progress">
        {steps.map((s, i) => (
          <li key={s.label}>
            <button className={s.done ? "done" : ""} aria-current={panel === ids[i] ? "step" : undefined} onClick={() => go(ids[i])}>
              <span>{s.done ? "✓" : i + 1}</span>{s.label}
            </button>
          </li>
        ))}
      </ol>
      {v?.hawl?.demo && <div className="testnet-banner"><Glyph name="forward" size={13} /> Demo fast mode: a lunar year (hawl) lasts {v.hawlSecs} seconds here so you can try the whole cycle. A real period runs a lunar year (354 days).</div>}
      {msg && <div className={`verdict ${msg.ok ? "fair" : "hold"}`} style={{ marginBottom: 14 }}>{msg.text} {msg.sig && <a className="x" href={explorer("tx", msg.sig)} target="_blank" rel="noreferrer">View tx ↗</a>}</div>}
      <div className="wallet-panels">
        <div hidden={panel !== "wallets"}>
          {!demoTrack ? <ZakatWallets onChange={setWallets} person={person} /> :
            <section className="card pad grid">
              <h2>Practice balance</h2>
              <p>Use test funds for a shortened zakat year. Practice receipts stay separate.</p>
              <p className="note">{next.text}</p>
            </section>}
        </div>
        {!unlocked && panel !== "wallets" && (
          <section className="card pad grid panel-preview">
            <h2>{{nisab: "Choose your threshold", hawl: "Track your zakat year", pay: "Review your payment", receipts: "Annual statement"}[panel]}</h2>
            <p className="note">{{
              nisab: "Compare your wealth with a gold or silver threshold. You can also estimate it without signing in.",
              hawl: "Choose your school of thought and record when your wealth reached nisab.",
              pay: "After your hawl ends, split zakat between eligible campaigns and confirm your intention. Devnet uses test funds only.",
              receipts: "Review past payments by year and save a PDF."
            }[panel]}</p>
            <div className="row wrap">
              {panel === "receipts" ? <Link className="btn" href="/zakat/statement">Open statement</Link> :
                <button className="btn" disabled={busy !== null} onClick={next.act}>{next.button}</button>}
              {panel === "pay" && !forOther && !demoTrack && <ZakatPayLink className="btn ghost">One-time zakat</ZakatPayLink>}
              {panel === "nisab" && <Link className="x" href="/zakat/calculator#nisab">Compare methods</Link>}
            </div>
          </section>
        )}
        {publicKey && sess.active && (
          <>
            <section hidden={panel !== "nisab"} id="nisab" className="card pad grid" style={{ gap: 10, scrollMarginTop: 90 }}>
              <h2 style={{ fontSize: 19 }}>Choose a nisab threshold</h2>
              <div className="row wrap" style={{ gap: 8 }}>
                {NISAB_METHODS.map((m) => <button key={m.basis} aria-pressed={chosen && basis === m.basis} className={"btn sm " + (chosen && basis === m.basis ? "" : "ghost")} onClick={() => setBasis(m.basis)} title={m.source}>{m.label}</button>)}
              </div>
              {!chosen && <div className="verdict hold">Select a method with guidance from your scholar.</div>}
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
              <div className="note">Amounts are declared by you; this is an estimate, not a fatwa.</div>
              </div>
              </details>
              <PriceStatus prices={prices} demo={demoTrack} />
              {calc?.nisabReview && <div className="verdict hold">Needs review: no usable {methodOf(basis).metal} price, so there is no nisab to compare with and no result yet.</div>}
              {calc && !calc.nisabReview && calc.missing.length > 0 && <div className="verdict hold">Needs review: {calc.missing.join(" and ")} you own has no usable price, so it is not counted and the figure is not final.</div>}
              {!!calc?.review.length && <div className="note">Needs review, not counted: {calc.review.map((r) => r.label + (r.note ? ` (${r.note})` : "")).join("; ")}.</div>}
              <div className="kpis">
                <div><span className="note">Net wealth</span><b>{usd(balance, 2)}</b></div>
                <div><span className="note">Nisab ({chosen ? `${methodOf(basis).label}: ${methodOf(basis).source}` : "choose a method"})</span><b>{!chosen || calc?.nisabReview ? "–" : usd(nisab, 2)}</b></div>
                <div><span className="note">{fixed ? "This period's estimate (kept from the first payment)" : "2.5% estimate"}</span><b style={{ color: periodDue ? "var(--brand)" : undefined }}>{!fixed && (!chosen || calc?.status === "unknown") ? "–" : (!fixed && calc?.status === "at-least" ? "≥ " : "") + usd(periodDue, 2)}</b>{fixed && Math.abs(fixed - due) >= 0.01 && <span className="note">today&apos;s figure: {usd(due, 2)}</span>}</div>
              </div>
              {v?.hawl && (
                <div className="kpis">
                  <div><span className="note">Paid this period · verified on Solana</span><b>{usd(v.period.verified, 2)}</b></div>
                  <div><span className="note">Declared · paid outside WhiteDon</span><b>{usd(v.period.declared, 2)}</b></div>
                  {v.guest && <div><span className="note">Card or Aani test payments · practice only{v.guest.correctedCents ? ` · ${usd(v.guest.correctedCents / 100, 2)} put back by refunds` : ""}</span><b>{usd(v.guest.netCents / 100, 2)}</b></div>}
                  <div><span className="note">Left to pay</span><b style={{ color: remaining ? "var(--brand)" : undefined }}>{usd(remaining, 2)}</b></div>
                </div>
              )}
              {v?.hawl && complete && !fixed && valuationOk && due > 0 && !blocked && (
                <div className="row wrap" style={{ gap: 8 }}>
                  <button className="btn ghost sm" disabled={!!busy} onClick={fixAmount}>{busy === "fix" ? "Waiting for your wallet…" : `Fix this period's amount at ${usd(due, 2)}`}</button>
                  <span className="note">One signature, no payment. Then you can pay it here or on the one-time page, in parts.</span>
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

            <section hidden={panel !== "hawl"} id="hawl" className="card pad grid" style={{ gap: 10, scrollMarginTop: 90 }}>
              <h2 style={{ fontSize: 19 }}>Your school and zakat year</h2>
              {v?.hawl ? <div className="note">Madhhab: <b>{MADHHAB.find((m) => m.key === v.hawl!.madhhab)?.name}</b> (fixed while this hawl runs).</div> : <div className="madhhab-rules">
                {MADHHAB.map((m) => (
                  <div key={m.key} className={(madhhab === m.key ? "on" : "") + (v?.hawl ? " locked" : "")} role="radio" aria-checked={madhhab === m.key} tabIndex={0} style={{ cursor: v?.hawl ? "not-allowed" : "pointer" }}
                    onClick={() => !v?.hawl && setMadhhab(m.key)} onKeyDown={(e) => { if (!v?.hawl && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); setMadhhab(m.key); } }}>
                    <b>{m.name}{madhhab === m.key ? " ✓" : ""}</b><span>{m.rule}</span>
                  </div>
                ))}
                {madhhab ? <div className="note">Saved in this browser and written into the signed hawl record.</div> : <div className="verdict hold">Select your madhhab to continue.</div>}
              </div>}
              {v?.ended && <div className="verdict hold">{v.ended.reason}</div>}
              {!!v?.history?.filter((h) => !h.current && h.remaining > 0).length && (
                <div className="verdict hold">Earlier periods with zakat still to pay: {v.history.filter((h) => !h.current && h.remaining > 0).map((h) => `period ${h.n} (${usd(h.remaining, 2)} of ${usd(h.estimate, 2)})`).join(", ")}. They are kept as they were; WhiteDon does not move them into this period.</div>
              )}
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
                        <summary className="note">Use my usual zakat date</summary>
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
                        {!complete && <button className="btn ghost sm" style={{ justifySelf: "start" }} disabled={busy !== null || !!checkBlock} onClick={() => signRecord("check")}>{busy === "check" ? "Signing…" : "Record a checkpoint (sign)"}</button>}
                        {!complete && checkBlock && <span className="note">{checkBlock}</span>}
                        {!complete && !checkBlock && endAsk && checkEnds && <div className="verdict hold grid" role="alert" style={{ gap: 8 }}>
                          <span><b>This would end your zakat year.</b> The figure read now is {usd(balance, 2)}{v.hawl.madhhab === "hanafi" ? "" : `, below the nisab of ${usd(nisab, 2)}`}. Sign only if that is really all you have; check your wallets and your list first.</span>
                          <span className="row wrap" style={{ gap: 8 }}><button className="btn sm" disabled={busy !== null} onClick={() => signRecord("check")}>Yes, sign and end this year</button><button className="btn ghost sm" onClick={() => setEndAsk(false)}>Keep my year running</button></span>
                        </div>}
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
                    {complete && remaining > 0 && <div className="note">Starting the next period closes this one with {usd(remaining, 2)} still to pay. It stays in your records under this period.</div>}
                    {complete && (
                      <button className="btn ghost sm" style={{ justifySelf: "start" }} disabled={busy !== null || blocked || !chosen || !madhhab || balance < nisab} onClick={() => signRecord("start")}>
                        {busy === "start" ? "Waiting for your wallet…" : remaining > 0 ? "Close this period and start the next (sign)" : "Start the next period (sign)"}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </section>

            <section hidden={panel !== "pay"} id="pay" className="card pad grid" style={{ gap: 10, scrollMarginTop: 90 }}>
              <h2 style={{ fontSize: 19 }}>Review your payment</h2>
              {!demoTrack && !forOther && !v?.hawl && <ZakatPayLink className="btn ghost">Give once without annual tracking</ZakatPayLink>}
              {complete && !paidAll && !eligible.length && <div role="status">No eligible campaign is available for this period. <button className="linkish" onClick={() => refreshChain()}>Check again</button></div>}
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
              <div className="note">{usd(remaining, 2)} due. Adjust the suggested amounts based on each campaign’s remaining need.</div>
              {plan && alloc.lines.map((p) => {
                const cand = cands.find((x) => x.id === p.campaign);
                return (
                <label key={p.campaign} className="allocation" style={{ gap: 12 }}>
                  <span><b>{metaById(p.campaign)?.title}</b> <span className="chip">{isPublicId(p.campaign) ? "sample campaign" : "charity campaign"}</span>{(() => { const rv = reviews.filter((r) => r.campaign === p.campaign).sort((a, b) => b.at - a.at)[0]; return rv ? <span className="chip" title={`${rv.method} · policy: ${rv.policy}`}>reviewed by {rv.reviewer}{rv.expert ? ` with ${rv.expert.name}` : ", no expert review"}</span> : <span className="chip warn">no eligibility review recorded</span>; })()}<span className="chip">takes {tokenName(p.mint)}</span>{cand?.why && !p.manual && <span className="note"> · not in the suggestion: {cand.why}</span>}</span>
                  <input className="input" style={{ maxWidth: 130 }} type="number" min={0} step={0.01} value={custom[p.campaign] ?? centsToUsd(p.cents).toFixed(2)} onChange={(e) => setCustom({ ...custom, [p.campaign]: e.target.value })} aria-label={`Zakat to ${metaById(p.campaign)?.title}`} />
                </label>
                );
              })}
              {Object.keys(custom).length > 0 && <button className="linkish note" style={{ justifySelf: "start" }} onClick={() => setCustom({})}>Back to the suggested split</button>}
              {alloc.undistributed > 0 && <div className="note">{usd(centsToUsd(alloc.undistributed), 2)} could not be placed: the zakat-category campaigns need less than that, or take a token this wallet does not hold. Type an amount yourself, or pay it later.</div>}
              {plan.overpay > 0 && (
                <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={overpayOk} onChange={(e) => setOverpayOk(e.target.checked)} /> <span className="note">I mean to give {usd(centsToUsd(plan.overpay), 2)} more zakat than is left for this period (it is recorded as zakat, not turned into sadaqah).</span></label>
              )}
              <details>
                <summary className="note">Add optional sadaqah</summary>
                <div style={{ marginTop: 8 }}>
              <div className="row between wrap" style={{ gap: 8 }}>
                <span className="note">Optional sadaqah to</span>
                <select className="input" style={{ maxWidth: 260 }} value={sadaqah.campaign} onChange={(e) => setSadaqah({ ...sadaqah, campaign: Number(e.target.value) })}>
                  <option value={0}>none</option>
                  {others.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
                </select>
                <input className="input" style={{ maxWidth: 110 }} type="number" min={0} step={0.01} value={sadaqah.amount} onChange={(e) => setSadaqah({ ...sadaqah, amount: e.target.value })} aria-label="Sadaqah amount" />
              </div>
                </div>
              </details>
              <label className={"niyyah " + (niyyah ? "on" : "")}>
                <span className="row" style={{ gap: 8 }}><input type="checkbox" checked={niyyah} onChange={(e) => setNiyyah(e.target.checked)} /> <b>{forOther ? `Niyyah: I intend this payment as ${name}'s zakat` : "Niyyah: I intend this payment as my zakat"}</b></span>
                <span className="note">Zakat needs the intention. In a real campaign the licensed charity is your agent (wakalah). WhiteDon only records what happens; the receipt records that you confirmed it.</span>
                <span className="note">{ZAKAT_REFUND_NOTE}</span>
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
              {plan.errors.length > 0 && <div className="verdict hold">{plan.errors.join(" ")}</div>}
              {payBlocked && <div className="verdict hold">A price this estimate needs is missing, so it cannot be fixed as this period&apos;s amount. Enter the price yourself in step 2, or wait for a live price.</div>}
              <div className="pay-summary">
                <div>Zakat <b>{usd(zakatTotal, 2)}</b></div>
                {plan.totalSadaqah > 0 && <div>Sadaqah <b>{usd(centsToUsd(plan.totalSadaqah), 2)}</b></div>}
                {Object.entries(plan.perMint).length > 1 && Object.entries(plan.perMint).map(([m,c]) => <div className="note" key={m}>{tokenName(m)} <span>{usd(centsToUsd(c),2)}</span></div>)}
                <div><b>Total payment</b><b>{usd(centsToUsd(plan.total), 2)}</b></div>
                <div className="note">Remaining zakat <span>{usd(centsToUsd(plan.remainingAfter), 2)}</span></div>
              </div>
              {pending && <div className="verdict hold grid" role="alert" style={{ gap: 8 }}>
                <span><b>A payment is still waiting.</b> {pending.label}: it was signed, but {pending.record ? "its receipt is not saved yet" : "Solana has not confirmed it yet"}. A new payment opens only after this one is checked.</span>
                <span className="row wrap" style={{ gap: 10 }}>
                  <button className="btn sm" disabled={busy !== null} onClick={() => settle(pending)}>{busy === "settle" ? "Checking…" : pending.record ? "Check it and save the receipt" : "Check it"}</button>
                  <a className="x" href={explorer("tx", pending.sig)} target="_blank" rel="noreferrer">See it on Solana ↗</a>
                  {unsaved === pending.sig && <button className="linkish note" onClick={() => { clearPending(localStorage, w, program, pending.sig); setPending(null); }}>Put it aside: I know it is already paid</button>}
                </span>
              </div>}
              <button className="btn" disabled={!!pending || !complete || !niyyah || (forOther && !onBehalf) || busy !== null || plan.errors.length > 0 || payBlocked || blocked || !chosen} onClick={pay}>
                {busy === "pay" ? "Waiting for your wallet…" : `Pay ${usd(centsToUsd(plan.total), 2)} in one signature`}
              </button>
              <div className="note">Devnet: you pay in test dollars, which have no real value.</div>
              {singleCause && !demoTrack && !forOther && !blocked && !payBlocked && <CardPayButton purpose="zakat" from="wallet" slug={singleCause.slug} usdCents={plan.totalZakat} label="Give separately by card or Aani" note="Test only · This will not reduce your yearly balance." />}
              {complete && usdcShort && <div className="note">This plan needs devnet USDC. Get free test USDC at faucet.circle.com (Solana Devnet); WhiteDon never swaps tUSD for USDC.</div>}
              {complete && short > 0 && (
                <div className="row between wrap" style={{ gap: 8 }}>
                  <span className="note">Your wallet holds {usd(bal ?? 0, 2)} test dollars, {usd(short, 2)} short of this payment.</span>
                  <button className="btn ghost sm" disabled={topping} onClick={topUp}>{topping ? "Sending…" : "Get 500 test dollars"}</button>
                </div>
              )}
              </>)}
              {v?.hawl && !demoTrack && (
                <details className="grid" style={{ gap: 8 }}>
                  <summary className="note">Record zakat paid elsewhere</summary>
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
          <aside hidden={panel !== "receipts"} className="card pad grid" style={{ gap: 8, alignContent: "start" }}>
            <h3 style={{ fontSize: 16 }}>Receipts and statement</h3>
            <Link className="btn sm" style={{ justifySelf: "start" }} href="/zakat/statement">Open my yearly statement</Link>
            {!v?.receipts.length && <div className="note">No zakat paid from this wallet yet.</div>}
            {v?.receipts.slice().reverse().map((r) => (
              <div key={r.tx} className="li">
                <div>
                  <b>{r.once ? "Separate payment" : r.review ? "Not counted" : `Period ${r.year}`}: {usd(r.zakat, 2)} zakat</b>{r.sadaqah ? ` + ${usd(r.sadaqah, 2)} sadaqah` : ""} <span className={"chip " + (r.declared || r.review ? "" : r.splits.every((x) => x.donation) ? "ok" : "")}>{r.review ? "needs review" : r.declared ? "declared" : r.splits.every((x) => x.donation) ? "verified" : "needs review"}</span>{r.demo && <span className="chip warn">demo</span>}
                  {(r.once || r.review) && <div className="note">{r.review ?? "made on the one-time page for this person: it does not change any period"}</div>}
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
          </>
        )}
        {unlocked && <div className="clean-line step-controls">
          {panel !== "wallets" ? <button className="btn ghost sm" onClick={() => go(ids[ids.indexOf(panel)-1])}>Back</button> : <span />}
          {panel !== "receipts" && <button className="btn ghost sm" onClick={() => go(ids[ids.indexOf(panel)+1])}>View {steps[ids.indexOf(panel)+1].label} →</button>}
        </div>}
      </div>
    </>
  );
}
