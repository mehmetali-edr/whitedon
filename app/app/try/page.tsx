"use client";
// "Try it in 60 seconds": the golden path as a checklist that ticks itself as you go (it reads your
// wallet, your donation receipts and your zakat record), plus a no-wallet tour of sample devnet runs.
import { useEffect, useState } from "react";
import Link from "next/link";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { explorer, PROGRAM_ID } from "@/lib/chain";
import { useChain } from "@/lib/useChain";
import { pickReceipt } from "@/components/ReceiptPath";
import { useQuiet } from "@/lib/quiet";
import { useTokenBalance } from "@/components/WalletCard";

type Z = { hawl: { startedAt: number } | null; receipts: { tx: string }[]; secondsLeft: number | null } | null;

export default function Try() {
  const { publicKey } = useWallet();
  const { setVisible } = useWalletModal();
  const address = publicKey?.toBase58() ?? null;
  const { bal, refresh } = useTokenBalance();
  const { state: s } = useChain();
  const [z, setZ] = useState<Z>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!address) return;
    const load = () => {
      fetch("/api/zakat?wallet=" + address, { cache: "no-store" }).then((r) => r.json()).then((j) => !j.error && setZ(j)).catch(() => {});
      refresh();
    };
    load();
    const id = setInterval(load, 6000);
    return () => clearInterval(id);
  }, [address, refresh]);

  async function faucet() {
    if (!address) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/faucet", { method: "POST", body: JSON.stringify({ wallet: address }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      setMsg("500 test dollars and a little SOL are on the way.");
      setTimeout(refresh, 2500);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const donations = s?.donations ?? [];
  const mine = donations.filter((d) => d.donor === address).sort((a, b) => b.time - a.time);
  const lastGift = mine[0];
  const quiet = useQuiet();
  const sample = pickReceipt(s, undefined, quiet);
  const funded = (bal ?? 0) > 0 || mine.length > 0;
  const hawl = !!z?.hawl || !!z?.receipts.length;
  const paid = !!z?.receipts.length;

  const steps: { done: boolean; title: string; body: React.ReactNode; action?: React.ReactNode }[] = [
    { done: !!address, title: "Connect a Solana wallet", body: "Phantom or Solflare, set to devnet. Nothing real is spent.",
      action: !address && <button className="btn sm" onClick={() => setVisible(true)}>Connect wallet</button> },
    { done: funded, title: "Get test dollars", body: "One click gives 500 tUSD (a devnet test token) and a little SOL for fees.",
      action: address && <button className="btn ghost sm" disabled={busy} onClick={faucet}>{busy ? "Sending…" : "Get test dollars"}</button> },
    { done: mine.length > 0, title: "Give to a campaign", body: "Your gift goes into the campaign's on-chain vault. Nobody can spend it until signers approve an invoice.",
      action: <Link className="btn ghost sm" href="/campaign/earthquake-relief">Open a campaign →</Link> },
    { done: false, title: "Track where it goes", body: "Your gift on one timeline: vault, invoice and AI auditor, the signatures, the supplier.",
      action: lastGift ? <Link className="btn ghost sm" href={`/track/${lastGift.pda}`}>Track my gift →</Link> : <span className="note">Appears after you give.</span> },
    { done: hawl, title: "Start your hawl", body: <>Pick your madhhab and start the zakat year with one signature. Demo fast mode: the year lasts a couple of minutes.{z?.hawl && !paid && z.secondsLeft !== null ? <b> {z.secondsLeft > 0 ? `${z.secondsLeft}s left.` : "Complete: zakat is due."}</b> : null}</>,
      action: <Link className="btn ghost sm" href="/zakat/wallet">Open the zakat wallet →</Link> },
    { done: paid, title: "Pay zakat with your niyyah", body: "Confirm the intention and pay: one transaction splits it across sample campaigns by need.",
      action: <Link className="btn ghost sm" href="/zakat/wallet">Pay zakat →</Link> },
    { done: false, title: "Get your receipt and see the impact", body: "Download a PDF receipt with a QR code, and see every number on the platform with its proof.",
      action: <Link className="btn ghost sm" href="/impact">Impact & receipt →</Link> },
  ];
  const countable = steps.filter((x) => x.title !== "Track where it goes" && !x.title.startsWith("Get your receipt"));
  const doneCount = countable.filter((x) => x.done).length;

  return (
    <>
      <div className="section-title page-hero">
        <div>
          <h1 style={{ fontSize: 30 }}>The whole story in about 60 seconds</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 700 }}>
            Gift or zakat → campaign vault → an audited invoice → paid to the supplier, with proof on Solana. Each step ticks itself when it happens on chain. Devnet: no real money.
          </p>
        </div>
      </div>
      <div className="grid" style={{ gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", alignItems: "start" }}>
        <div className="card pad grid" style={{ gap: 4 }}>
          <div className="row between"><h2 style={{ fontSize: 18 }}>With a wallet</h2><span className="chip">{doneCount}/{countable.length} done</span></div>
          <ol className="try-steps">
            {steps.map((st, i) => (
              <li key={i} className={st.done ? "done" : ""}>
                <span className="try-dot" aria-hidden>{st.done ? "✓" : i + 1}</span>
                <div className="grid" style={{ gap: 6 }}>
                  <b>{st.title}{st.done ? <span className="sr-only"> (done)</span> : null}</b>
                  <span className="note">{st.body}</span>
                  {!st.done && st.action}
                </div>
              </li>
            ))}
          </ol>
          {msg && <div className="note" style={{ marginTop: 8 }}>{msg}</div>}
        </div>
        <div className="card pad grid" style={{ gap: 10 }}>
          <h2 style={{ fontSize: 18 }}>No wallet? Look at sample runs</h2>
          <div className="note">Test runs with test money. Every transaction is on Solana devnet and can be checked on the explorer.</div>
          <ul className="try-links">
            {sample && <li><Link className="x" href={sample.track}>One test gift, from the vault to the delivery →</Link></li>}
            <li><Link className="x" href="/review">Invoices with the AI auditor&apos;s flags and reasons →</Link></li>
            <li><Link className="x" href="/signers">The signatures that release a payment →</Link></li>
            <li><Link className="x" href="/impact">Every number with its proof →</Link></li>
            <li><Link className="x" href="/verify">Check an invoice file against its on-chain fingerprint →</Link></li>
            <li><Link className="x" href="/org/desk">How a charity gets verified →</Link></li>
            <li><Link className="x" href="/goods">Give goods; the depot signs the receipt →</Link></li>
            <li><Link className="x" href="/give/earthquake-relief">Give from a phone: Solana Pay QR and Blink →</Link></li>
            <li><Link className="x" href="/zakat/calculator">Zakat calculator, no wallet needed →</Link></li>
            <li><Link className="x" href="/demo">Demo mode: the whole flow with demo keys →</Link></li>
            <li><a className="x" href={explorer("address", PROGRAM_ID.toBase58())} target="_blank" rel="noreferrer">The WhiteDon program on the Solana explorer ↗</a></li>
          </ul>
        </div>
      </div>
    </>
  );
}
