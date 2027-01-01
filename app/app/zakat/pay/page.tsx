"use client";
// One zakat payment, and what it counts toward, only as the giver says (R02): their current zakat
// period, a separate payment, or a payment for someone else (their period, or separate for them).
// Nothing is inferred from the amount, the date, a link or the payer. The review's numbers come from
// the server (lib/zakatLinkServer); the draft stays in this tab (sessionStorage, never the URL).
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { CAMPAIGNS } from "@/lib/catalog";
import { useChain, refreshChain } from "@/lib/useChain";
import { useOrgs } from "@/lib/useOrgs";
import { useSession } from "@/lib/useSession";
import { canTakeGifts } from "@/lib/orgTypes";
import { PROGRAM_ID, confirmTx, ended, tokenName, usd } from "@/lib/chain";
import { buildDonateTx, KIND, preflight } from "@/lib/donate";
import { memoIx } from "@/lib/memo";
import { programError } from "@/lib/errors";
import { isPublicId } from "@/lib/publicTotals";
import { zakatEligible } from "@/lib/zakat";
import { parseCents, remainingNeed } from "@/lib/zakatAllocation";
import { checkoutProblem, DRAFT } from "@/lib/zakatCheckout";
import { confirmKey, readLinkDraft, type Choice, type LinkDraft, type Target, LINK_DRAFT_VERSION } from "@/lib/zakatLink";
import { NOT_COLLECTOR } from "@/lib/zakatLabel";
import { ME, WAKALAH_NOTE, addPerson, personHash, personName } from "@/lib/people";
import { usePeople } from "@/components/People";
import { PENDING_TEXT, askPending, clearPending, pendingKey, readPending, savePending, type Pending } from "@/lib/zakatPending";
import { markQuiet } from "@/lib/quiet";
import CardPayButton, { useCardPayments } from "@/components/CardPayButton";

type Review = {
  campaign: { id: number; title: string; remainingCents: number }; problem: string | null; cents: number; choice: Choice; toPeriod: boolean;
  period?: { id: string; n: number; startedAt: number; dueAt: number; estimateCents: number; demo: boolean; nowCents: number; afterCents: number; overCents: number };
};
const randomHex = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, "0")).join("");
const day = (s: number) => new Date(s * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

async function zakatApi<T>(body: object): Promise<T> {
  const r = await fetch("/api/zakat", { method: "POST", body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ error: "The server could not be reached." }));
  if (!r.ok) throw new Error(j.error ?? "The server could not be reached.");
  return j;
}

export default function Checkout() {
  const { state, error } = useChain();
  const orgs = useOrgs();
  const { connection } = useConnection();
  const { publicKey, sendTransaction, signMessage } = useWallet();
  const { setVisible } = useWalletModal();
  const sess = useSession();
  const [people, savePeople] = usePeople();
  const [draft, setDraft] = useState<LinkDraft | null>(null);
  const [reviewed, setReviewed] = useState<number[]>([]);
  const [notice, setNotice] = useState("");
  const [intent, setIntent] = useState("");
  const [onBehalf, setOnBehalf] = useState("");
  const [overpay, setOverpay] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [sent, setSent] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [saved, setSaved] = useState<"" | "saved" | "review" | "failed">("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [slow, setSlow] = useState(false);
  const [review, setReview] = useState<Review | null>(null);
  const [reviewErr, setReviewErr] = useState("");
  const [hash, setHash] = useState<string | undefined>(undefined);
  const [newName, setNewName] = useState("");
  const slug = draft?.slug ?? "";
  const card = useCardPayments(slug);
  const cents = parseCents(draft?.amount) ?? 0;
  const wallet = publicKey?.toBase58() ?? "";
  const program = PROGRAM_ID.toBase58();
  const choice = draft?.choice;
  const person = choice === "period" ? draft?.person : choice === "other" ? draft?.person : undefined;
  const target: Target | undefined = choice === "other" ? draft?.target : choice === "period" ? "period" : undefined;
  const toPeriod = choice === "period" || (choice === "other" && target === "period");

  // the draft: loaded once, checked against this wallet and program; a choice made with another one is dropped
  const loaded = useRef(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 12000);
    fetch("/api/zakat-review", { cache: "no-store" }).then((r) => r.json())
      .then((j) => setReviewed((j.reviews ?? []).map((r: { campaign: number }) => r.campaign)))
      .catch(() => setNotice("Could not load eligibility reviews. Only sample campaigns are available."));
    return () => clearTimeout(timer);
  }, []);
  // a payment still waiting, from this tab, another tab or the zakat wallet (lib/zakatPending)
  useEffect(() => {
    const look = () => setPending(readPending(localStorage, wallet, program));
    look();
    const on = (e: StorageEvent) => { if (e.key === null || e.key === pendingKey(wallet, program)) look(); };
    window.addEventListener("storage", on);
    return () => window.removeEventListener("storage", on);
  }, [wallet, program]);
  const done = (sig: string) => { clearPending(localStorage, wallet, program, sig); setPending(null); };
  useEffect(() => {
    if (loaded.current && draft) return;
    const raw = sessionStorage.getItem(DRAFT);
    const { draft: d, notice: n } = readLinkDraft(raw, Date.now(), { wallet, program });
    if (raw && !d) setNotice("Your previous selection expired. Please check the campaign and amount again.");
    else if (n) setNotice(n);
    const next = d ?? { v: LINK_DRAFT_VERSION, slug: "", amount: "", at: Date.now() };
    if (n) sessionStorage.setItem(DRAFT, JSON.stringify(next));
    setDraft(next);
    loaded.current = true;
  }, [wallet, program]); // eslint-disable-line react-hooks/exhaustive-deps
  // a wallet change after loading: a choice bound to the old wallet is dropped and the giver is told
  const lastWallet = useRef("");
  useEffect(() => {
    if (!draft) return;
    if (wallet && draft.wallet && draft.wallet !== wallet && draft.choice) {
      const next: LinkDraft = { v: LINK_DRAFT_VERSION, slug: draft.slug, amount: draft.amount, at: Date.now() };
      setDraft(next); sessionStorage.setItem(DRAFT, JSON.stringify(next));
      setNotice("Your earlier choice was made with another wallet, so it was cleared. Choose again.");
    }
    if (lastWallet.current !== wallet) { setIntent(""); setOverpay(""); setOnBehalf(""); setReview(null); }
    lastWallet.current = wallet;
  }, [wallet]); // eslint-disable-line react-hooks/exhaustive-deps

  // the server sees a person only as a salted hash; "demo" is the practice track
  useEffect(() => {
    if (!people || !person || person === ME) return setHash(undefined);
    if (person === "demo") return setHash("demo");
    personHash(people.salt, person).then(setHash);
  }, [people, person]);

  function update(change: Partial<LinkDraft>) {
    if (!draft || lock.current) return;
    const next: LinkDraft = { ...draft, ...change, at: Date.now(), wallet: wallet || draft.wallet, program };
    // the period is read again whenever the person, the track or the choice changes
    if ("choice" in change || "person" in change || "target" in change) delete next.period;
    setDraft(next);
    setIntent(""); setOverpay(""); setOnBehalf(""); setReview(null); setReviewErr("");
    setNotice("");
    sessionStorage.setItem(DRAFT, JSON.stringify(next));
  }

  const options = CAMPAIGNS.filter((m) => zakatEligible(m.category)).map((m) => {
    const c = state?.campaigns.find((x) => x.id === m.id);
    const sample = isPublicId(m.id);
    const remaining = c ? remainingNeed(c.goal, c.raised) : 0;
    const problem = !c ? "Unavailable" : checkoutProblem({ closed: ended(c), verified: canTakeGifts(orgs?.orgs, m.org), approved: reviewed.includes(m.id) || sample, remaining });
    return { m, c, sample, remaining, problem };
  });
  const selected = options.find((o) => o.m.slug === slug);
  const ready = !!state && !!orgs && !error;
  const campaignOk = ready && !!selected && !selected.problem && cents > 0 && cents <= selected.remaining;
  // what must be chosen before the review: the choice, and for someone else the person, the target and their consent
  const choiceMissing = !choice ? "Choose how this payment counts." : choice === "period" && !person ? "Choose your period or your practice period." :
    choice === "other" && (!person || person === ME || person === "demo") ? "Choose the person you pay for." : choice === "other" && !target ? "Choose their period or a separate payment for them." : "";
  const needsServer = choice === "period" || choice === "other";
  const linkBody = { wallet, choice, person: hash, target, period: draft?.period, campaign: selected?.m.id, cents };
  const approval = confirmKey({ wallet, choice, person, target, period: review?.period?.id, program, slug, cents });
  const reviewOk = !needsServer || (!!review && !review.problem && (!toPeriod || !!review.period) && review.cents === cents && review.campaign.id === selected?.m.id);
  const over = !!review?.period && review.period.overCents > 0;
  const consentOk = choice !== "other" || onBehalf === approval;
  const overOk = !over || overpay === approval;
  const canPay = campaignOk && !choiceMissing && reviewOk && consentOk && overOk && intent === approval;

  const loadReview = useCallback(async () => {
    setReviewErr(""); setReview(null);
    if (!wallet) return setVisible(true);
    if (!sess.active) { try { await sess.signIn(); } catch { return setReviewErr("Sign-in failed. Check your wallet and try again."); } }
    try {
      const r = await zakatApi<Review>({ action: "link-review", ...linkBody, period: undefined });
      setReview(r);
      if (r.period && draft) {
        const next = { ...draft, period: r.period.id, wallet, program, at: Date.now() };
        setDraft(next); sessionStorage.setItem(DRAFT, JSON.stringify(next));
      }
    } catch (e) { setReviewErr((e as Error).message); }
  }, [wallet, sess, linkBody, draft, program, setVisible]); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * A payment waiting for its receipt: what the chain says about it. Landed: its receipt is saved (or, for
   * a separate payment for oneself, nothing more is needed). Failed, or never landed and expired: the
   * page is free again. Unknown: it keeps waiting, and no new payment can start.
   */
  async function check(p: Pending) {
    const st = await askPending(p);
    if (st === "landed") {
      if (sent) setConfirmed(true);
      if (p.record) return save(p);
      done(p.sig);
      return setNotice("That payment is on Solana and recorded as a separate payment.");
    }
    if (st !== "unknown") { done(p.sig); setSent(""); lock.current = false; }
    setNotice(PENDING_TEXT[st]);
  }

  /** saves the receipt of a signed payment; a failure keeps it here to try again, never a second payment */
  async function save(p: Pending) {
    if (!p.record) return;
    try {
      const v = await zakatApi<{ receipts: { tx: string; review?: string }[] }>({ action: "commit", record: p.record, sig: p.sig });
      const mine = v.receipts.find((r) => r.tx === p.sig);
      setSaved(mine?.review ? "review" : "saved");
      if (mine?.review) setNotice(mine.review);
      done(p.sig);
      // a payment started in the zakat wallet with "give quietly": marked now that its receipt is saved
      if (p.quiet) await (signMessage ? markQuiet(p.sig, wallet, signMessage) : Promise.reject(new Error("this wallet cannot sign messages"))).catch((e) => setNotice(`The receipt is saved, but the gift could not be marked as quiet: ${(e as Error).message}`));
      if (!sent) setNotice((n) => n || "That payment is on Solana and its receipt is saved.");
    } catch (e) {
      setSaved("failed");
      setNotice(`The payment is on Solana, but its receipt is not saved yet: ${(e as Error).message}`);
    }
  }

  async function pay() {
    if (lock.current || !canPay || !publicKey || !selected?.c || ended(selected.c)) return;
    // one payment at a time: a signed one still waiting for its receipt blocks a new one
    const waiting = pending ?? readPending(localStorage, wallet, program);
    if (waiting) { setPending(waiting); return setNotice("A payment is still waiting for its receipt. Check it first."); }
    lock.current = true;
    setBusy(true);
    setNotice("");
    let sig = "";
    try {
      const amount = cents / 100;
      // the record first (the server checks campaign, period, person and amount again)
      const prep = needsServer ? await zakatApi<{ record: object | null; memo: string | null }>({ action: "link-prepare", ...linkBody, overpay: over && overpay === approval, niyyah: true, onBehalf: choice === "other" && onBehalf === approval }) : { record: null, memo: null };
      const tx = await buildDonateTx(connection, publicKey, [{ campaignId: selected.m.id, amount }], KIND.zakat);
      // the receipt memo and the zakat gift go in the same transaction
      if (prep.memo) tx.add(memoIx(publicKey, prep.memo));
      const problem = await preflight(connection, tx, publicKey, amount);
      if (problem) { setNotice(problem.reason); return; }
      // the last check, just before the signature
      if (needsServer) await zakatApi({ action: "link-recheck", ...linkBody, overpay: over && overpay === approval });
      // its own blockhash, so the page can later tell a transaction that can no longer land
      const bh = await connection.getLatestBlockhash();
      tx.recentBlockhash = bh.blockhash;
      tx.lastValidBlockHeight = bh.lastValidBlockHeight;
      sig = await sendTransaction(tx, connection);
      setSent(sig);
      // kept in this browser until the chain settles it, also for a separate payment (no second payment after a reload or in another tab)
      const p: Pending = { record: prep.record, sig, label: selected.m.title, at: Date.now(), lastValid: bh.lastValidBlockHeight };
      savePending(localStorage, wallet, program, p); setPending(p);
      sessionStorage.removeItem(DRAFT);
      await confirmTx(connection, sig);
      setConfirmed(true);
      refreshChain();
      if (p.record) await save(p);
      else done(sig);
    } catch (e) {
      setNotice(sig ? "Confirmation unavailable. Check this transaction and save its receipt below before making another payment." : programError(e));
    } finally {
      if (!sig) lock.current = false;
      setBusy(false);
    }
  }

  const addSomeone = () => {
    if (!people) return;
    const id = randomHex(8);
    const n = addPerson(people, newName, id);
    if (n === people) return setNotice("Enter a new name (up to 40 characters, not already in your list).");
    // the new person is chosen here only: the zakat wallet's own selection stays as it was
    savePeople({ ...n, active: people.active });
    setNewName("");
    update({ person: id });
  };

  const who = person === "demo" ? "Me (practice period)" : person ? personName(people, person) : "";
  const periodLabel = review?.period ? `${review.period.demo ? "Practice period" : "Period"} ${review.period.n} · ${day(review.period.startedAt)} to ${day(review.period.dueAt)}` : "";

  if (!draft) return <p role="status">Loading checkout…</p>;
  if (sent) return <section className="z-calc checkout card pad">
    <h1>{confirmed ? "Zakat payment confirmed" : "Payment submitted"}</h1>
    <p>{selected?.m.title ?? pending?.label} · {usd(cents / 100, 2)} · Solana devnet</p>
    <p role="status">{notice || (confirmed ? (saved === "saved" ? (toPeriod ? "Your test transaction is recorded and counted toward the period you chose." : "Your test transaction is recorded as a separate payment for " + (who || "you") + ".") : saved === "review" ? "Recorded, but kept for review and not counted." : needsServer ? "Saving the receipt…" : "Your test transaction is recorded as a separate payment.") : "Waiting for confirmation…")}</p>
    {pending && <button className="btn ghost" disabled={busy} onClick={() => check(pending)}>{pending.record ? "Check this transaction and save the receipt" : "Check this transaction"}</button>}
    <Link className="btn" href={"/track/" + sent}>Track this transaction</Link>
    {confirmed && <Link className="x" href="/zakat/statement">View statement</Link>}
  </section>;

  return <div className="z-calc checkout">
    <header><h1>Give zakat</h1><p>Choose what this payment counts toward · Test funds only</p><p className="note">{NOT_COLLECTOR}</p></header>
    {pending && <section className="card pad" role="alert">
      <b>A payment is waiting{pending.record ? " for its receipt" : " for Solana"}.</b> {pending.label}: the transaction is signed{pending.record ? ", but its receipt was not saved" : ", but this page did not see it confirmed"}. A new payment starts only after it is checked.
      <div className="row wrap" style={{ gap: 8, marginTop: 8 }}>
        <button className="btn ghost sm" disabled={busy || (!!pending.record && !wallet)} onClick={() => { setBusy(true); check(pending).finally(() => setBusy(false)); }}>{pending.record ? "Check this transaction and save the receipt" : "Check this transaction"}</button>
        <Link className="x" href={"/track/" + pending.sig}>Check it on Solana</Link>
        {saved === "failed" && <button className="x" onClick={() => { done(pending.sig); setSaved(""); setNotice(""); }}>Put it aside: I know it is already paid</button>}
      </div>
      {!wallet && pending.record && <p className="note">Connect and sign in with the wallet that paid to save it.</p>}
    </section>}
    <div className="checkout-grid">
      <section className="card pad">
        <h2>1. Choose a campaign</h2>
        {!ready ? <p role="status">{error || slow ? "Unable to verify campaigns." : "Checking campaigns…"}</p> :
          options.map(({ m, sample, problem, remaining }) =>
            <label className="cause-choice" key={m.id}>
              <input type="radio" name="cause" value={m.slug} checked={slug === m.slug} disabled={!!problem || busy} onChange={() => update({ slug: m.slug })} />
              <span><b>{m.title}</b><small>{m.org} · {sample ? "Sample · No eligibility review" : problem || "Eligibility reviewed"}</small>
                <small>{problem || usd(remaining / 100, 2) + " still needed"}</small></span>
            </label>)}
        {ready && slug && (!selected || selected.problem) && <p role="alert">Your selected campaign is unavailable. Choose another campaign.</p>}
        {ready && !options.some((o) => !o.problem) && <p>No eligible campaign is open. Your amount is saved in this tab.</p>}
        {(error || (!ready && slow) || (ready && !options.some((o) => !o.problem))) &&
          <button className="btn ghost" onClick={() => location.reload()} disabled={busy}>Retry campaign check</button>}
        <h2>2. Confirm your amount</h2>
        <label>Amount in USD<input className="input" inputMode="decimal" placeholder="0.00" value={draft.amount} disabled={busy}
          onChange={(e) => { const amount = e.target.value.replace(",", "."); if (/^\d{0,12}(\.\d{0,2})?$/.test(amount)) update({ amount }); }} /></label>
        {draft.amount && !cents && <p role="alert">Enter a positive amount with up to two decimals.</p>}
        {selected && !selected.problem && cents > selected.remaining && <p role="alert">This exceeds the remaining need. <button className="x" disabled={busy} onClick={() => update({ amount: (selected.remaining / 100).toFixed(2) })}>Use {usd(selected.remaining / 100, 2)}</button></p>}

        <fieldset className="grid" style={{ gap: 10, border: 0, padding: 0, margin: 0 }}>
          <legend><h2>3. What does this payment count toward?</h2></legend>
          <label className="cause-choice"><input type="radio" name="choice" checked={choice === "period"} disabled={busy} onChange={() => update({ choice: "period", person: undefined })} />
            <span><b>Count it toward my current zakat period</b><small>It lowers what is left of your period in the zakat wallet. Needs your wallet, signed in.</small></span></label>
          {choice === "period" && <div className="grid" style={{ gap: 8, paddingLeft: 30 }} role="radiogroup" aria-label="Which period">
            <label className="row" style={{ gap: 8 }}><input type="radio" name="track" checked={person === ME} disabled={busy} onChange={() => update({ person: ME })} /> My period</label>
            <label className="row" style={{ gap: 8 }}><input type="radio" name="track" checked={person === "demo"} disabled={busy} onChange={() => update({ person: "demo" })} /> My practice period (test money, from demo mode in the zakat wallet)</label>
          </div>}
          <label className="cause-choice"><input type="radio" name="choice" checked={choice === "separate"} disabled={busy} onChange={() => update({ choice: "separate", person: undefined, target: undefined })} />
            <span><b>Record it as a separate payment</b><small>A one-time gift of zakat. It does not change any period. No sign-in needed.</small></span></label>
          <label className="cause-choice"><input type="radio" name="choice" checked={choice === "other"} disabled={busy} onChange={() => update({ choice: "other", person: undefined, target: undefined })} />
            <span><b>Pay for someone else</b><small>For a person in your list (their name stays in this browser). Their balance, never yours.</small></span></label>
          {choice === "other" && <div className="grid" style={{ gap: 8, paddingLeft: 30 }}>
            <label>Person<select className="input" value={person && person !== ME && person !== "demo" ? person : ""} disabled={busy} onChange={(e) => update({ person: e.target.value || undefined })}>
              <option value="">Choose a person</option>
              {(people?.list ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select></label>
            <div className="row" style={{ gap: 8 }}>
              <input className="input" style={{ marginTop: 0 }} placeholder="Add someone: their name" value={newName} maxLength={40} disabled={busy} onChange={(e) => setNewName(e.target.value)} aria-label="Name of the person to add" />
              <button className="btn ghost sm" style={{ width: "auto", flex: "none", whiteSpace: "nowrap" }} disabled={busy || !newName.trim()} onClick={addSomeone}>Add</button>
            </div>
            {person && person !== ME && person !== "demo" && <div className="grid" style={{ gap: 6 }} role="radiogroup" aria-label="What it counts toward for them">
              <label className="row" style={{ gap: 8 }}><input type="radio" name="target" checked={target === "period"} disabled={busy} onChange={() => update({ target: "period" })} /> Their current zakat period</label>
              <label className="row" style={{ gap: 8 }}><input type="radio" name="target" checked={target === "separate"} disabled={busy} onChange={() => update({ target: "separate" })} /> A separate payment for them</label>
            </div>}
          </div>}
        </fieldset>
      </section>

      <aside className="card pad">
        <h2>4. Review and pay</h2>
        <div className="pay-summary link-summary">
          <div><span>Campaign</span><span>{selected?.m.title ?? "Choose a campaign"}</span></div>
          <div><span>Intention</span><span>Zakat</span></div>
          <div><span>For</span><span>{choice === "other" ? who || "Choose a person" : choice === "period" && person === "demo" ? "Me (practice)" : "Me"}</span></div>
          <div><span>Counts toward</span><span>{!choice ? "Not chosen yet" : choice === "separate" || target === "separate" ? "No period: a separate payment" : periodLabel || (choice === "other" ? "Their current period" : person === "demo" ? "Your practice period" : "Your current period") + " (shown after the check)"}</span></div>
          {review?.period && <>
            <div><span>Left now</span><span>{usd(review.period.nowCents / 100, 2)}</span></div>
            <div><span>Expected left after</span><span>{usd(review.period.afterCents / 100, 2)}</span></div>
          </>}
          <div><span>Amount</span><strong>{usd(cents / 100, 2)}</strong></div>
        </div>
        {!campaignOk ? <p role="status" className="note">{!selected || selected.problem ? "Select an open campaign to continue." : "Check your amount to see payment options."}</p>
          : choiceMissing ? <p role="status" className="note">{choiceMissing}</p>
          : <>
            {needsServer && !reviewOk && <>
              <p className="note">The numbers come from your signed records on the server. {toPeriod ? "They show the period and what is left of it." : ""}</p>
              <button className="btn ghost" disabled={busy} onClick={loadReview}>{!wallet ? "Connect wallet" : !sess.active ? "Sign in and check" : "Check the numbers"}</button>
            </>}
            {reviewErr && <p role="alert">{reviewErr} {/period|estimate|due/i.test(reviewErr) && <Link className="x" href="/zakat/wallet">Open the zakat wallet →</Link>}</p>}
            {review?.problem && <p role="alert">{review.problem}</p>}
            {reviewOk && <>
              {over && <label className="cause-choice"><input type="checkbox" disabled={busy} checked={overpay === approval} onChange={(e) => setOverpay(e.target.checked ? approval : "")} /><span>This is {usd(review!.period!.overCents / 100, 2)} more than what is left for the period. I want to pay more.</span></label>}
              {choice === "other" && <label className="cause-choice"><input type="checkbox" disabled={busy} checked={onBehalf === approval} onChange={(e) => setOnBehalf(e.target.checked ? approval : "")} /><span>I give this with their permission and intention (niyyah). <small>{WAKALAH_NOTE}</small></span></label>}
              <label className="cause-choice"><input type="checkbox" disabled={busy} checked={intent === approval} onChange={(e) => setIntent(e.target.checked ? approval : "")} /><span>{choice === "other" ? "I intend this payment as their zakat." : "I intend this payment as my zakat."}</span></label>
              {choice === "separate" && <p className="note">Paying before your zakat year ends? Ask your scholar. A separate payment is not taken off your period on its own.</p>}
              <p className="note">Solana devnet · {tokenName(selected?.c?.mint)}. Your address, amount, campaign and zakat designation will be public. The amount may reveal your wealth.{needsServer ? " The person and the period stay in your private records, not on Solana." : ""}</p>
              {!publicKey ? <button className="btn" disabled={busy} onClick={() => setVisible(true)}>Connect wallet</button> :
                <button className="btn" onClick={pay} disabled={busy || !canPay || !!pending}>{busy ? "Waiting for wallet…" : "Pay " + usd(cents / 100, 2) + " with " + wallet.slice(0, 4) + "…" + wallet.slice(-4)}</button>}
              {choice === "separate" && <>
                {!card && <p className="note">Only wallet payments are currently available for this campaign.</p>}
                {card && <p className="note">Card or Aani · Separate AED test payment without a wallet. No Solana receipt. You can count it toward your practice period from its receipt page.</p>}
                {card && !busy && (intent === approval ? <CardPayButton purpose="zakat" from="campaign" slug={slug} usdCents={cents} note="" /> : <button disabled className="btn ghost">Confirm intention to pay by card or Aani</button>)}
              </>}
            </>}
          </>}
        {notice && <p role="alert">{notice}</p>}
        <Link className="x" href="/zakat/wallet">Open the zakat wallet →</Link>
      </aside>
    </div>
  </div>;
}
