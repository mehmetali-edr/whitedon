"use client";
// Scanned at the distribution point: confirm what arrived, with your wallet or the one-time code.
import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import bs58 from "bs58";
import { useWallet } from "@solana/wallet-adapter-react";
import { metaById } from "@/lib/catalog";
import type { HandoffView } from "@/lib/lastmile";
import { HandoffRow } from "@/components/LastMile";
import { TxLink } from "@/components/Bits";

const confirmText = (h: { id: string; label: string }, count: number, condition: string) =>
  `WhiteDon last mile: I confirm receiving ${count} × ${h.label} (${condition}) at hand-off ${h.id}. This moves no funds.`;

export default function ConfirmPage() {
  return (
    <Suspense fallback={<div className="card pad note">Loading…</div>}>
      <Confirm />
    </Suspense>
  );
}

function Confirm() {
  const { id } = useParams<{ id: string }>();
  const q = useSearchParams();
  const { publicKey, signMessage } = useWallet();
  const [h, setH] = useState<HandoffView | null | undefined>(undefined);
  const [code, setCode] = useState(q.get("c") ?? "");
  const [count, setCount] = useState(1);
  const [condition, setCondition] = useState("ok");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; tx?: string | null } | null>(null);

  useEffect(() => {
    fetch("/api/lastmile?id=" + encodeURIComponent(id)).then((r) => r.json()).then((j) => setH(j.handoff ?? null)).catch(() => setH(null));
  }, [id]);

  async function send(useWallet: boolean) {
    if (!h) return;
    setBusy(true);
    setMsg(null);
    try {
      const body: Record<string, unknown> = { action: "confirm", id: h.id, count, condition };
      if (useWallet) {
        if (!publicKey || !signMessage) throw new Error("Connect a wallet that can sign messages, or use the code.");
        body.wallet = publicKey.toBase58();
        body.signature = bs58.encode(await signMessage(new TextEncoder().encode(confirmText(h, count, condition))));
      } else body.code = code;
      const r = await fetch("/api/lastmile", { method: "POST", body: JSON.stringify(body) }).then((x) => x.json());
      if (r.error) throw new Error(r.error);
      setH(r.handoff);
      setMsg({ ok: true, text: `Thank you. ${r.confirmation.count} confirmed as ${r.confirmation.condition === "ok" ? "received in good condition" : r.confirmation.condition}; the record is a hash on Solana.`, tx: r.confirmation.tx });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  if (h === undefined) return <div className="card pad note">Loading…</div>;
  if (!h) return <div className="card pad">This hand-off code was not found. <Link className="x" href="/">Home</Link></div>;
  const meta = metaById(h.campaign);
  const left = h.expected - h.confirmations.reduce((a, c) => a + c.count, 0);
  return (
    <>
      <div className="section-title page-hero">
        <div>
          <h1 style={{ fontSize: 28 }}>Did this arrive?</h1>
          <div className="note mono" style={{ marginTop: 4 }}>Hand-off {h.id}</div>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 680 }}>
            <b>{h.label}</b> for {meta ? <Link className="x" href={`/campaign/${meta.slug}`}>{meta.title}</Link> : `campaign #${h.campaign}`}. Confirm what you received. We record only the count and the condition, never your name.
          </p>
        </div>
      </div>
      <div className="c-grid" style={{ marginTop: 0 }}>
        <section className="card pad grid" style={{ gap: 12, alignSelf: "start" }}>
          {left <= 0 ? (
            <div className="verdict fair">Everything at this point has been confirmed. Thank you.</div>
          ) : (
            <>
              <label className="row between" style={{ gap: 12 }}><span>How many did you receive?</span><input className="input" style={{ maxWidth: 110 }} type="number" min={1} max={left} value={count} onChange={(e) => setCount(Math.max(1, Math.min(left, Number(e.target.value))))} /></label>
              <div className="row wrap" style={{ gap: 8 }}>
                {[["ok", "Arrived in good condition"], ["partial", "Some were missing"], ["damaged", "Arrived damaged"]].map(([k, l]) => (
                  <button key={k} className={"btn sm " + (condition === k ? "" : "ghost")} onClick={() => setCondition(k)}>{l}</button>
                ))}
              </div>
              <div className="grid" style={{ gap: 8 }}>
                <b>Confirm with the code from the QR</b>
                <div className="row wrap" style={{ gap: 8 }}>
                  <input className="input mono" style={{ maxWidth: 200, textTransform: "uppercase" }} placeholder="Code" value={code} onChange={(e) => setCode(e.target.value)} />
                  <button className="btn" disabled={busy || !code} onClick={() => send(false)}>{busy ? "Sending…" : "Confirm"}</button>
                </div>
              </div>
              <div className="grid" style={{ gap: 6 }}>
                <b>Or confirm with your wallet</b>
                <span className="note">Signs a short message (free, moves no funds). One confirmation per wallet.</span>
                <button className="btn ghost" style={{ justifySelf: "start" }} disabled={busy || !publicKey} onClick={() => send(true)}>{publicKey ? "Sign and confirm" : "Connect a wallet (top right) first"}</button>
              </div>
            </>
          )}
          {msg && <div className={`verdict ${msg.ok ? "fair" : "hold"}`}>{msg.text} {msg.tx && <TxLink sig={msg.tx} />}</div>}
        </section>
        <aside className="card pad grid" style={{ gap: 8, alignContent: "start" }}>
          <h3 style={{ fontSize: 16 }}>This hand-off</h3>
          <HandoffRow h={h} />
          <div className="note">The charity made this code on {new Date(h.createdAt).toLocaleDateString()}{h.tx && <> (<TxLink sig={h.tx} label="on chain" />)</>}.</div>
        </aside>
      </div>
    </>
  );
}
