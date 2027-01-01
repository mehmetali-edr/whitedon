"use client";
// Phone giving for one campaign: a Solana Pay QR (transaction request) that any Solana Pay
// wallet can scan, plus the same gift as a Blink. The server only builds the donate transaction;
// the donor's wallet signs it. A random reference key in the QR lets this page see it land.
import { use, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import QRCode from "qrcode";
import { Keypair } from "@solana/web3.js";
import { archived, metaBySlug } from "@/lib/catalog";
import { explorer } from "@/lib/chain";
import { useCanGive } from "@/components/OrgBadge";

type Status = { status: "waiting" | "done" | "failed"; tx?: string; error?: string };

export default function Give({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const meta = metaBySlug(slug);
  const verified = useCanGive(meta?.org);
  const [amount, setAmount] = useState(25);
  const [reference, setReference] = useState<string | null>(null);
  const [origin, setOrigin] = useState("");
  const [qr, setQr] = useState<string | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    setOrigin(location.origin);
    setReference(Keypair.generate().publicKey.toBase58());
  }, []);

  const payUri = useMemo(() => {
    if (!origin || !reference) return "";
    return "solana:" + encodeURIComponent(`${origin}/api/pay/${slug}?amount=${amount}&reference=${reference}`);
  }, [origin, reference, slug, amount]);
  const actionUrl = origin ? `${origin}/api/actions/give/${slug}` : "";
  const blinkUrl = actionUrl ? `https://dial.to/?action=${encodeURIComponent("solana-action:" + actionUrl)}&cluster=devnet` : "";

  useEffect(() => {
    if (!payUri) return;
    QRCode.toDataURL(payUri, { margin: 1, width: 560, color: { dark: "#171d1c", light: "#ffffff" } }).then(setQr).catch(() => setQr(null));
  }, [payUri]);

  // Watch the chain for a transaction that carries this page's reference key.
  useEffect(() => {
    if (!reference || status?.status === "done") return;
    const id = setInterval(async () => {
      if (document.hidden) return;
      const r = await fetch("/api/pay/status?reference=" + reference, { cache: "no-store" }).then((x) => x.json()).catch(() => null);
      if (r && !r.error) setStatus(r);
    }, 3000);
    return () => clearInterval(id);
  }, [reference, status?.status]);

  if (!meta) return <div className="card pad">Campaign not found. <Link className="x" href="/">Home</Link></div>;

  const copy = (what: string, text: string) => navigator.clipboard?.writeText(text).then(() => setCopied(what));
  const again = () => {
    setStatus(null);
    setReference(Keypair.generate().publicKey.toBase58());
  };

  return (
    <div className="grid" style={{ gap: 14, maxWidth: 620, margin: "0 auto" }}>
      <div className="card pad grid" style={{ gap: 6 }}>
        <h1 style={{ fontSize: 24 }}>{meta.title}</h1>
        <div className="note">{meta.org} · {meta.location} · devnet, no real money</div>
        <div className="note">A phone gift is general giving (sadaqah), never zakat. To give zakat, use <Link className="x" href="/zakat/pay">the zakat page</Link>.</div>
      </div>

      {archived(meta.id) ? (
        <div className="card pad verdict wait">This campaign is in the archive and takes no new gifts. <Link className="x" href={`/give/${archived(meta.id)!.now}`}>Give to the current one →</Link></div>
      ) : verified === false ? (
        <div className="card pad verdict hold">This organization is not verified yet, so it can&apos;t take donations.</div>
      ) : status?.status === "done" ? (
        <div className="card pad grid" style={{ gap: 10 }}>
          <b style={{ fontSize: 18 }}>Thank you! ${amount} is in the campaign vault.</b>
          <div className="note">Nobody can spend it until independent signers approve a supplier invoice.</div>
          {status.tx && (
            <div className="row wrap" style={{ gap: 12 }}>
              <a className="x" href={explorer("tx", status.tx)} target="_blank" rel="noreferrer">✓ On Solana</a>
              <Link className="x" href={`/track/${status.tx}`}>Track where it goes →</Link>
            </div>
          )}
          <button className="btn ghost sm" style={{ justifySelf: "start" }} onClick={again}>Give again</button>
        </div>
      ) : (
        <div className="card pad grid" style={{ gap: 14 }}>
          <div className="grid" style={{ gap: 6 }}>
            <span className="note">Amount (test dollars)</span>
            <div className="amounts">
              {[10, 25, 50, 100].map((p) => (
                <button key={p} className={amount === p ? "on" : ""} onClick={() => setAmount(p)}>${p}</button>
              ))}
            </div>
          </div>

          <div className="row wrap" style={{ gap: 18, alignItems: "center" }}>
            <div style={{ background: "#fff", borderRadius: 16, padding: 10, boxShadow: "0 6px 24px rgba(16,28,25,.12)" }}>
              {qr ? <img src={qr} alt="Solana Pay QR code" width={220} height={220} style={{ display: "block" }} /> : <div style={{ width: 220, height: 220 }} />}
            </div>
            <div className="grid" style={{ gap: 8, flex: "1 1 220px" }}>
              <b>Scan with a Solana Pay wallet</b>
              <ol className="try-links note" style={{ margin: 0 }}>
                <li>Open Phantom or Solflare (set to devnet) and scan.</li>
                <li>The wallet shows a ${amount} gift to {meta.title}. Approve it.</li>
                <li>This page turns green when the gift lands.</li>
              </ol>
              <a className="btn sm" style={{ justifySelf: "start" }} href={payUri}>On this phone? Open the wallet</a>
            </div>
          </div>

          {status?.status === "failed" ? (
            <div className="verdict hold">The payment failed on chain: {status.error}</div>
          ) : (
            <div className="note">Waiting for your wallet… {reference && <span className="mono" style={{ fontSize: 11 }}>ref {reference.slice(0, 6)}…</span>}</div>
          )}

          <details className="audit-more">
            <summary>Share it as a Blink</summary>
            <div className="grid" style={{ gap: 8, marginTop: 8 }}>
              <div className="note">
                The same gift as a Solana Action: wallets and sites that show Blinks render the buttons ($10, $25, $50 or any amount) right where the link is posted.
              </div>
              <div className="row wrap" style={{ gap: 8 }}>
                <a className="btn ghost sm" href={blinkUrl} target="_blank" rel="noreferrer">Open the Blink</a>
                <button className="btn ghost sm" onClick={() => copy("blink", blinkUrl)}>{copied === "blink" ? "Copied ✓" : "Copy Blink link"}</button>
                <button className="btn ghost sm" onClick={() => copy("action", "solana-action:" + actionUrl)}>{copied === "action" ? "Copied ✓" : "Copy action URL"}</button>
              </div>
            </div>
          </details>
          <div className="note" style={{ fontSize: 12 }}>
            Your wallet needs a little devnet SOL and test dollars. <Link className="x" href={`/campaign/${slug}`}>Get them on the campaign page</Link>.
          </div>
        </div>
      )}
    </div>
  );
}
