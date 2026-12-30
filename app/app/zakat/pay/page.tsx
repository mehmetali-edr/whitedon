"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { CAMPAIGNS } from "@/lib/catalog";
import { useChain, refreshChain } from "@/lib/useChain";
import { useOrgs } from "@/lib/useOrgs";
import { canTakeGifts } from "@/lib/orgTypes";
import { confirmTx, ended, tokenName, usd } from "@/lib/chain";
import { buildDonateTx, KIND, preflight } from "@/lib/donate";
import { programError } from "@/lib/errors";
import { isPublicId } from "@/lib/publicTotals";
import { zakatEligible } from "@/lib/zakat";
import { parseCents, remainingNeed } from "@/lib/zakatAllocation";
import { checkoutProblem, DRAFT, readDraft, type Draft } from "@/lib/zakatCheckout";
import CardPayButton, { useCardPayments } from "@/components/CardPayButton";

export default function Checkout() {
  const { state, error } = useChain();
  const orgs = useOrgs();
  const { connection } = useConnection();
  const { publicKey, sendTransaction } = useWallet();
  const { setVisible } = useWalletModal();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [reviewed, setReviewed] = useState<number[]>([]);
  const [notice, setNotice] = useState("");
  const [intent, setIntent] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [sent, setSent] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [slow, setSlow] = useState(false);
  const slug = draft?.slug ?? "";
  const card = useCardPayments(slug);
  const cents = parseCents(draft?.amount) ?? 0;
  const wallet = publicKey?.toBase58() ?? "";
  const approval = JSON.stringify([wallet, slug, cents]);

  useEffect(() => {
    const raw = sessionStorage.getItem(DRAFT);
    const saved = readDraft(raw, Date.now());
    if (raw && !saved) setNotice("Your previous selection expired. Please check the campaign and amount again.");
    setDraft(saved ?? { slug: "", amount: "", at: Date.now() });
    const timer = setTimeout(() => setSlow(true), 12000);
    fetch("/api/zakat-review", {cache:"no-store"}).then(r => r.json())
      .then(j => setReviewed((j.reviews ?? []).map((r: {campaign: number}) => r.campaign)))
      .catch(() => setNotice("Could not load eligibility reviews. Only sample campaigns are available."));
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => { setIntent(""); }, [wallet]);

  function update(change: Partial<Draft>) {
    if (!draft || lock.current) return;
    const next = {...draft, ...change, at: Date.now()};
    setDraft(next);
    setIntent("");
    setNotice("");
    sessionStorage.setItem(DRAFT, JSON.stringify(next));
  }

  const options = CAMPAIGNS.filter(m => zakatEligible(m.category)).map(m => {
    const c = state?.campaigns.find(x => x.id === m.id);
    const sample = isPublicId(m.id);
    const remaining = c ? remainingNeed(c.goal, c.raised) : 0;
    const problem = !c ? "Unavailable" : checkoutProblem({
      closed: ended(c), verified: canTakeGifts(orgs?.orgs, m.org),
      approved: reviewed.includes(m.id) || sample, remaining
    });
    return {m, c, sample, remaining, problem};
  });
  const selected = options.find(o => o.m.slug === slug);
  const ready = !!state && !!orgs && !error;
  const valid = ready && !!selected && !selected.problem && cents > 0 && cents <= selected.remaining;

  async function pay() {
    if (lock.current || !valid || !publicKey || !selected?.c || ended(selected.c) || intent !== approval) return;
    lock.current = true;
    setBusy(true);
    setNotice("");
    let sig = "";
    try {
      const amount = cents / 100;
      const tx = await buildDonateTx(connection, publicKey, [{ campaignId: selected.m.id, amount }], KIND.zakat);
      const problem = await preflight(connection, tx, publicKey, amount);
      if (problem) { setNotice(problem.reason); return; }
      sig = await sendTransaction(tx, connection);
      setSent(sig);
      sessionStorage.removeItem(DRAFT);
      await confirmTx(connection, sig);
      setConfirmed(true);
      refreshChain();
    } catch (e) {
      setNotice(sig ? "Confirmation unavailable. Check the transaction before making another payment." : programError(e));
    } finally {
      if (!sig) lock.current = false;
      setBusy(false);
    }
  }

  if (!draft) return <p role="status">Loading checkout…</p>;
  if (sent) return <section className="z-calc checkout card pad">
    <h1>{confirmed ? "Zakat payment confirmed" : "Payment submitted"}</h1>
    <p>{selected?.m.title} · {usd(cents / 100, 2)} · Solana devnet</p>
    <p role="status">{notice || (confirmed ? "Your test transaction is recorded." : "Waiting for confirmation…")}</p>
    <Link className="btn" href={"/track/" + sent}>Track this transaction</Link>
    {confirmed && <Link className="x" href="/zakat/statement">View statement</Link>}
  </section>;

  return <div className="z-calc checkout">
    <header><h1>Give zakat</h1><p>One-time payment for yourself · Test funds only</p></header>
    <div className="checkout-grid">
      <section className="card pad">
        <h2>1. Choose a campaign</h2>
        {!ready ? <p role="status">{error || slow ? "Unable to verify campaigns." : "Checking campaigns…"}</p> :
          options.map(({m, sample, problem, remaining}) =>
            <label className="cause-choice" key={m.id}>
              <input type="radio" name="cause" value={m.slug} checked={slug === m.slug} disabled={!!problem || busy} onChange={() => update({slug:m.slug})}/>
              <span><b>{m.title}</b><small>{m.org} · {sample ? "Sample · No eligibility review" : problem || "Eligibility reviewed"}</small>
                <small>{problem || usd(remaining / 100,2) + " still needed"}</small></span>
            </label>)}
        {ready && slug && (!selected || selected.problem) && <p role="alert">Your selected campaign is unavailable. Choose another campaign.</p>}
        {ready && !options.some(o => !o.problem) && <p>No eligible campaign is open. Your amount is saved in this tab.</p>}
        {(error || (!ready && slow) || (ready && !options.some(o => !o.problem))) &&
          <button className="btn ghost" onClick={() => location.reload()} disabled={busy}>Retry campaign check</button>}
        <h2>2. Confirm your amount</h2>
        <label>Amount in USD<input className="input" inputMode="decimal" placeholder="0.00" value={draft.amount} disabled={busy}
          onChange={e => {const amount = e.target.value.replace(",", "."); if (/^\d{0,12}(\.\d{0,2})?$/.test(amount)) update({amount});}} /></label>
        {draft.amount && !cents && <p role="alert">Enter a positive amount with up to two decimals.</p>}
        {selected && !selected.problem && cents > selected.remaining && <p role="alert">This exceeds the remaining need. <button className="x" disabled={busy} onClick={() => update({amount:(selected.remaining / 100).toFixed(2)})}>Use {usd(selected.remaining / 100,2)}</button></p>}
      </section>
      <aside className="card pad">
        <h2>3. Choose how to pay</h2>
        <div className="pay-summary"><span>{selected?.m.title ?? "Choose a campaign"}</span><strong>{usd(cents / 100,2)}</strong></div>
        <p className="note">A one-time gift won’t reduce the balance of a tracked zakat year.</p>
        {!valid && <p role="status" className="note">{!selected || selected.problem ? "Select an open campaign to continue." : "Check your amount to see payment options."}</p>}
        {valid && <>
          <label className="cause-choice"><input type="checkbox" disabled={busy} checked={intent === approval} onChange={e => setIntent(e.target.checked ? approval : "")}/><span>My zakat is due and I intend this payment as zakat.</span></label>
          <p className="note">Solana devnet · {tokenName(selected.c?.mint)}. Your address, amount, campaign and zakat designation will be public. The amount may reveal your wealth.</p>
          {!publicKey ? <button className="btn" disabled={busy} onClick={() => setVisible(true)}>Connect wallet</button> :
            <button className="btn" onClick={pay} disabled={busy || intent !== approval}>{busy ? "Waiting for wallet…" : "Pay " + usd(cents/100,2) + " with " + wallet.slice(0,4) + "…" + wallet.slice(-4)}</button>}
          {!card && <p className="note">Only wallet payments are currently available for this campaign.</p>}
          {card && <p className="note">Card or Aani · Separate AED test payment without a wallet. No Solana receipt.</p>}
          {card && !busy && (intent === approval ? <CardPayButton purpose="zakat" from="campaign" slug={slug} usdCents={cents} note="" /> : <button disabled className="btn ghost">Confirm intention to pay by card or Aani</button>)}
        </>}
        {notice && <p role="alert">{notice}</p>}
        <Link className="x" href="/zakat/wallet">Manage a yearly payment or pay for someone else →</Link>
      </aside>
    </div>
  </div>;
}
