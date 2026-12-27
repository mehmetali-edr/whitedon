"use client";
// "I received it": the last step of a gift, confirmed by the person it reached. With their own wallet,
// or with a one-time code a verified witness gives them (no wallet needed). Only a hash and the asnaf
// class go on chain (program v8).
import Link from "next/link";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { explorer, short, usd } from "@/lib/chain";
import { useChain, refreshChain } from "@/lib/useChain";
import { metaById } from "@/lib/catalog";
import { ASNAF, ELIGIBILITY_NOTE, zakatEligible } from "@/lib/zakat";
import { confirmReceipt, issueReceiptCode, newReceiptCode } from "@/lib/v5";
import { programError } from "@/lib/errors";
import { PAYOUT_LABEL, deliverySteps, payoutState } from "@/lib/invoiceState";

export default function ReceivedPage() {
  return (
    <Suspense fallback={<div className="card pad note">Loading…</div>}>
      <Received />
    </Suspense>
  );
}

function Received() {
  const q = useSearchParams();
  const { state } = useChain();
  const { connection } = useConnection();
  const wallet = useWallet();
  const { setVisible } = useWalletModal();
  const [pick, setPick] = useState(q.get("invoice") ?? "");
  const [asnaf, setAsnaf] = useState(0);
  const [code, setCode] = useState("");
  const [issued, setIssued] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; sig?: string } | null>(null);

  const paid = (state?.invoices ?? []).filter((i) => i.status === "paid" && metaById(i.campaign)).sort((a, b) => b.time - a.time);
  const inv = paid.find((i) => i.pda === pick) ?? null;
  const camp = inv ? state?.campaigns.find((c) => c.id === inv.campaign) ?? null : null;
  const meta = inv ? metaById(inv.campaign) : undefined;
  const zakat = !!meta && zakatEligible(meta.category);
  const cls = zakat ? asnaf || inv?.asnaf || 0 : 0;
  const isWitness = !!wallet.publicKey && !!state?.registry?.witnesses.some((w) => w.wallet === wallet.publicKey!.toBase58() && w.active);

  async function run(key: string, f: () => Promise<void>) {
    setBusy(key);
    setMsg(null);
    try { await f(); } catch (e) { setMsg({ ok: false, text: programError(e) }); } finally { setBusy(null); }
  }
  const byWallet = () => run("wallet", async () => {
    if (!wallet.publicKey) return setVisible(true);
    const sig = await confirmReceipt(connection, wallet, camp!, inv!, cls);
    refreshChain();
    setMsg({ ok: true, text: "Thank you. Your confirmation is on Solana with the asnaf class. Your wallet address is public as its signer.", sig });
  });
  const byCode = () => run("code", async () => {
    const j = await fetch("/api/receipt", { method: "POST", body: JSON.stringify({ invoice: inv!.pda, code }) }).then((r) => r.json());
    if (!j.ok) throw new Error(j.error);
    refreshChain();
    setCode("");
    setMsg({ ok: true, text: "Thank you. The delivery is now marked as received, with your code's fingerprint only.", sig: j.sig });
  });
  const issue = () => run("issue", async () => {
    if (!wallet.publicKey) return setVisible(true);
    const c = newReceiptCode();
    const sig = await issueReceiptCode(connection, wallet, camp!, inv!, cls, c);
    setIssued(c);
    refreshChain();
    setMsg({ ok: true, text: "Code issued. Only its fingerprint is on Solana.", sig });
  });

  return (
    <>
      <div className="section-title page-hero">
        <div>
          <h1 style={{ fontSize: 30 }}>I received it</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 700 }}>
            The last step of a gift belongs to the person it reached. They confirm it with a one-time code from the witness who handed it over (no wallet, no name), or with their own wallet. Payment, the witness's delivery record, a partial delivery, the recipient's confirmation and the charity's eligibility assessment are shown as separate steps.
          </p>
        </div>
      </div>

      <section className="card pad grid" style={{ gap: 10 }}>
        <h2 style={{ fontSize: 19 }}>1. Which delivery?</h2>
        <select className="input" value={pick} onChange={(e) => { setPick(e.target.value); setIssued(null); setMsg(null); setAsnaf(0); }} aria-label="Delivery">
          <option value="">Choose a paid invoice…</option>
          {paid.map((i) => <option key={i.pda} value={i.pda}>{metaById(i.campaign)?.title}: {i.description} ({usd(i.amount)})</option>)}
        </select>
        {inv && (
          <div className="note">
            {meta?.title} · {inv.description} · paid {usd(inv.amount)} · <a className="x" href={explorer("address", inv.pda)} target="_blank" rel="noreferrer">on Solana ↗</a>
            {inv.asnaf ? <> · tagged for zakat: <b>{ASNAF[inv.asnaf - 1]?.name}</b> ({ASNAF[inv.asnaf - 1]?.en})</> : null}
          </div>
        )}
        {inv && camp && (
          <div className="grid" style={{ gap: 4 }}>
            <div className="note"><b>Payout:</b> {PAYOUT_LABEL[payoutState(camp, inv)]}</div>
            {deliverySteps(inv).map((s) => (
              <div key={s.key} className="row" style={{ gap: 8, alignItems: "baseline" }}>
                <span className={"chip " + (s.state === "done" ? "ok" : s.state === "warn" ? "warn" : "")}>{s.state === "done" ? "✓" : s.state === "warn" ? "!" : "·"} {s.label}</span>
                <span className="note">{s.detail}</span>
              </div>
            ))}
          </div>
        )}
        {inv && zakat && (
          <label className="row between wrap" style={{ gap: 8 }}>
            <span>Who received it (asnaf)</span>
            <select className="input" style={{ maxWidth: 280 }} value={cls} onChange={(e) => setAsnaf(Number(e.target.value))} aria-label="Asnaf">
              <option value={0}>Choose…</option>
              {ASNAF.map((a, i) => <option key={a.key} value={i + 1}>{a.name} ({a.en})</option>)}
            </select>
          </label>
        )}
        {inv && zakat && <div className="note">{ELIGIBILITY_NOTE}</div>}
        {inv?.receipts?.length ? (
          <div className="note">
            Already confirmed: {inv.receipts.filter((r) => r.confirmed).length} · waiting for a code: {inv.receipts.filter((r) => !r.confirmed).length}.{" "}
            {inv.receipts.filter((r) => r.confirmed).map((r) => <span key={r.pda}><a className="x" href={explorer("address", r.pda)} target="_blank" rel="noreferrer">{r.byCode ? "by code" : "by wallet"}{r.asnaf ? `, ${ASNAF[r.asnaf - 1]?.name}` : ""} ↗</a> </span>)}
          </div>
        ) : null}
      </section>

      {inv && (!zakat || cls > 0) && (
        <div className="c-grid">
          <section className="card pad grid" style={{ gap: 10 }}>
            <h2 style={{ fontSize: 19 }}>2. I&apos;m the recipient</h2>
            <div className="grid" style={{ gap: 6 }}>
              <b>I have a code from the witness</b>
              <div className="row wrap" style={{ gap: 8 }}>
                <input className="input mono" style={{ maxWidth: 200 }} placeholder="WD-XXXX-XXXX" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} aria-label="One-time code" />
                <button className="btn" disabled={busy !== null || !/^WD-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code.trim())} onClick={byCode}>{busy === "code" ? "Sending…" : "Confirm with the code"}</button>
              </div>
              <span className="note">No wallet needed: WhiteDon pays the network fee.</span>
            </div>
            <div className="grid" style={{ gap: 6 }}>
              <b>Or with my own wallet</b>
              <button className="btn ghost" style={{ justifySelf: "start" }} disabled={busy !== null} onClick={byWallet}>{busy === "wallet" ? "Waiting for your wallet…" : wallet.publicKey ? "I received it (sign)" : "Connect wallet"}</button>
              <span className="note">Needs a little devnet SOL. Be aware: your wallet address signs this transaction, so it is public on Solana and linked to this delivery. If that matters, use a code from the witness instead.</span>
            </div>
          </section>
          <section className="card pad grid" style={{ gap: 10 }}>
            <h2 style={{ fontSize: 19 }}>3. I&apos;m the witness</h2>
            <div className="note">Verified witnesses give a one-time code to a recipient without a wallet. The code is shown once; Solana keeps only its fingerprint.</div>
            {!wallet.publicKey ? (
              <button className="btn ghost" style={{ justifySelf: "start" }} onClick={() => setVisible(true)}>Connect the witness wallet</button>
            ) : !isWitness ? (
              <div className="note">This wallet ({short(wallet.publicKey.toBase58())}) is not a verified witness. <Link className="x" href="/registry">Registry</Link></div>
            ) : (
              <button className="btn" style={{ justifySelf: "start" }} disabled={busy !== null} onClick={issue}>{busy === "issue" ? "Waiting for your wallet…" : "Issue a one-time code (sign)"}</button>
            )}
            {issued && <div className="verdict fair"><b className="mono" style={{ fontSize: 20 }}>{issued}</b><br /><span className="note">Give this to the recipient now. It is not shown again.</span></div>}
          </section>
        </div>
      )}

      {msg && <div className={"verdict " + (msg.ok ? "fair" : "hold")}>{msg.text} {msg.sig && <a className="x" href={explorer("tx", msg.sig)} target="_blank" rel="noreferrer">See it on Solana ↗</a>}</div>}
    </>
  );
}
