"use client";
// From one donation to the suppliers its campaign paid, step by step, each step on Solana.
import { use, useEffect, useState } from "react";
import Link from "next/link";
import { explorer, short } from "@/lib/chain";
import { ago } from "@/components/Bits";
import type { Track } from "@/lib/track";
import { FingerprintCheck } from "@/components/Fingerprint";
import ReceiptButton from "@/components/ReceiptButton";
import { Glyph, type GlyphName } from "@/components/Glyph";
import ShareTrack from "@/components/ShareTrack";
import { useSession } from "@/lib/useSession";

const ICON: Record<string, GlyphName> = { donation: "heart", vault: "lock", invoice: "receipt", held: "stop", photo: "camera", approved: "pen", released: "check", vetoed: "ban", waiting: "hourglass", lastmile: "handshake", delivery: "box" };

export default function TrackPage({ params }: { params: Promise<{ ref: string }> }) {
  const { ref } = use(params);
  const [t, setT] = useState<(Track & { shareError?: string; privateUntil?: number }) | null>(null);
  const session = useSession();
  const token = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("t");
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const load = () =>
      fetch("/api/track/" + ref + (token ? "?t=" + encodeURIComponent(token) : ""), { cache: "no-store" })
        .then(async (r) => {
          const j = await r.json();
          if (!live) return;
          if (r.ok) { setT(j); setErr(null); } else setErr(j.error);
        })
        .catch(() => {});
    load();
    const id = setInterval(load, 15000);
    return () => { live = false; clearInterval(id); };
  }, [ref, token]);
  const giver = !!t?.donor && session.active && session.address === t.donor;
  const isSig = ref.length > 60;

  return (
    <>
      <div className="section-title page-hero">
        <div>
          <h1 style={{ fontSize: 30 }}>Where this gift went</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 700 }}>
            From the gift to the vault, the supplier&apos;s invoice and the AI Auditor, the signers, the payout and who confirmed the delivery. Test dollars on Solana devnet. Every step links to the Solana explorer, so you don&apos;t have to take our word for it.
          </p>
          <div className="note mono" style={{ marginTop: 8 }}>
            {isSig ? "tx" : "receipt"} <a className="x" href={explorer(isSig ? "tx" : "address", ref)} target="_blank" rel="noreferrer">{ref.slice(0, 10)}…{ref.slice(-6)}</a>
          </div>
        </div>
      </div>
      {err && <div className="card pad note">{err} <Link className="x" href="/impact">My donations →</Link></div>}
      {!t && !err && <div className="card pad note">Reading Solana…</div>}
      {t?.shareError && <div className="card pad note" style={{ marginBottom: 16 }}>{t.shareError} The public view is shown below.</div>}
      {t?.privateUntil && <div className="card pad note" style={{ marginBottom: 16 }}>A private link from the giver: it shows the amount of this quiet gift, not the giver&apos;s wallet. It works until {new Date(t.privateUntil * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}.</div>}
      {t?.parts.map((p) => (
        <div key={p.receipt} className="card pad grid" style={{ gap: 12, marginBottom: 16 }}>
          <div className="row between wrap" style={{ gap: 8 }}>
            <h2 style={{ fontSize: 20 }}>{p.slug ? <Link className="x" href={`/campaign/${p.slug}`}>{p.title}</Link> : p.title}</h2>
            {p.quiet && !p.privateLink && !giver ? <span className="note">{p.kind} · given quietly, amount not shown</span> : p.card ? <span className="note">Card payment (test) ${p.amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} · {p.fund === "zakat" ? "zakat" : "sadaqah"} · no spending estimate for card payments</span> : <span className="note">{p.kind} ${p.amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}{p.used === null ? ` · no spending estimate (${p.estimateNote ?? "not known"})` : ` · about $${p.used.toFixed(2)} spent so far (an estimate), $${(p.left ?? 0).toFixed(2)} still in the vault`}</span>}
          </div>
          <ol className="track">
            {p.steps.map((s, i) => (
              <li key={i} className={s.tone ?? ""}>
                <span className="track-dot">{ICON[s.kind] ? <Glyph name={ICON[s.kind]} size={15} /> : "•"}</span>
                <div>
                  <b>{s.title}</b>
                  {s.detail && <div className="note">{s.detail}</div>}
                  {s.file && <div className="row wrap note" style={{ gap: 10 }}><a className="x" href={s.file.href} target="_blank" rel="noreferrer">{s.file.label}</a><FingerprintCheck href={s.file.href} onChain={s.file.hash} /></div>}
                  <div className="note">
                    {s.who && <>by {/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s.who) ? <span className="mono">{short(s.who)}</span> : s.who} · </>}
                    {s.at ? ago(s.at) + " · " : ""}
                    {s.tx && <><a className="x" href={explorer("tx", s.tx)} target="_blank" rel="noreferrer">✓ on Solana</a></>}
                    {!s.tx && s.addr && <><a className="x" href={explorer("address", s.addr)} target="_blank" rel="noreferrer">✓ on Solana</a></>}
                  </div>
                </div>
              </li>
            ))}
          </ol>
          <div className="row between wrap note" style={{ fontSize: 12, gap: 8 }}>
            <span>Vault <a className="x mono" href={explorer("address", p.vault)} target="_blank" rel="noreferrer">{short(p.vault)}</a>. {p.fund === "zakat" ? "Zakat is kept apart in the vault: only invoices tagged for zakat recipients can use it." : "Money in a vault is pooled with the other general gifts: untagged invoices are paid from them."}</span>
            {!p.card && (!p.quiet || giver) && <ReceiptButton receipt={p.receipt} tx={isSig ? ref : p.steps[0]?.tx} />}
          </div>
          {!p.privateLink && <ShareTrack path={isSig ? ref : p.receipt} title={p.title} quiet={!!p.quiet} receipt={p.receipt} giver={giver} />}
        </div>
      ))}
    </>
  );
}
