"use client";
// Share where a gift goes: copy the link, send it on WhatsApp, or show a QR. Family follows it without
// a wallet. The site sends nothing itself: WhatsApp opens with the text ready, the person sends it.
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { shareText, whatsappUrl } from "@/lib/shareLinks";

type Link = { id: string; receipt: string; createdAt: number; expiresAt: number; revoked?: number };

export default function ShareTrack({ path, title, quiet, receipt, giver }: { path: string; title: string; quiet: boolean; receipt?: string; giver?: boolean }) {
  const own = !!giver;
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(location.origin), []);
  // a quiet gift offers no share prompt; its giver can still make a private link on purpose
  if (quiet && !(giver && receipt)) return null;
  if (!origin) return null;
  return quiet ? <PrivateLinks receipt={receipt!} title={title} origin={origin} /> : <SharePanel url={`${origin}/track/${path}`} title={title} quiet={!own} sees={`the campaign, this gift and its amount, the invoices it helped pay and who confirmed the delivery. ${own ? "Your" : "The giver\u2019s"} wallet shows in short form, as on the public page. Nothing about anyone\u2019s wealth or other gifts.`} />;
}

export function SharePanel({ url, title, quiet, sees, until }: { url: string; title: string; quiet: boolean; sees: string; until?: number }) {
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [showQr, setShowQr] = useState(false);
  useEffect(() => {
    if (showQr && !qr) QRCode.toDataURL(url, { margin: 1, width: 200 }).then(setQr, () => setQr(null));
  }, [showQr, qr, url]);
  const copy = async () => {
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div className="grid" style={{ gap: 8 }}>
      <div className="row wrap" style={{ gap: 8 }}>
        <button className="btn ghost sm" onClick={copy}>{copied ? "Copied" : "Copy link"}</button>
        <a className="btn ghost sm" href={whatsappUrl(shareText(title, url, quiet))} target="_blank" rel="noreferrer">Send on WhatsApp</a>
        <button className="btn ghost sm" onClick={() => setShowQr(!showQr)} aria-expanded={showQr}>{showQr ? "Hide QR" : "QR code"}</button>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {showQr && qr && <img src={qr} alt={`QR code for ${url}`} width={200} height={200} style={{ background: "#fff", borderRadius: 8, padding: 6 }} />}
      <div className="note">Whoever opens it sees: {sees}{until ? ` The link stops working on ${new Date(until * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}.` : ""}</div>
    </div>
  );
}

function PrivateLinks({ receipt, title, origin }: { receipt: string; title: string; origin: string }) {
  const [days, setDays] = useState(30);
  const [made, setMade] = useState<{ token: string; expiresAt: number } | null>(null);
  const [links, setLinks] = useState<Link[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => fetch("/api/share", { cache: "no-store" }).then((r) => r.json()).then((j) => setLinks((j.links ?? []).filter((l: Link) => l.receipt === receipt)), () => setErr("Your links could not be read."));
  useEffect(() => { load(); }, [receipt]); // eslint-disable-line react-hooks/exhaustive-deps
  const make = async () => {
    setBusy(true); setErr(null);
    const j = await fetch("/api/share", { method: "POST", body: JSON.stringify({ receipt, days }) }).then((r) => r.json()).catch(() => ({ error: "The link could not be made." }));
    setBusy(false);
    if (j.error) return setErr(j.error);
    setMade({ token: j.token, expiresAt: j.expiresAt });
    load();
  };
  const revoke = async (id: string) => {
    const j = await fetch("/api/share", { method: "POST", body: JSON.stringify({ action: "revoke", id }) }).then((r) => r.json()).catch(() => ({ error: "Could not turn it off." }));
    if (j.error) setErr(j.error);
    if (made) setMade(null);
    load();
  };
  const now = Date.now() / 1000;
  return (
    <details className="grid" style={{ gap: 8 }}>
      <summary className="x" style={{ cursor: "pointer" }}>Share privately with family</summary>
      <div className="note">You gave quietly, so the public page shows neither your wallet nor the amount. A private link shows the amount to whoever has it, never your wallet. Only you can make one, and you can turn it off at any time.</div>
      <div className="row wrap" style={{ gap: 8 }}>
        <label className="note">Works for <select className="input" style={{ maxWidth: 100 }} value={days} onChange={(e) => setDays(Number(e.target.value))}>{[7, 30, 90].map((d) => <option key={d} value={d}>{d} days</option>)}</select></label>
        <button className="btn sm" disabled={busy} onClick={make}>{busy ? "Making…" : "Make a private link"}</button>
      </div>
      {made && <SharePanel url={`${origin}/track/${receipt}?t=${made.token}`} title={title} quiet sees="the campaign, this gift and its amount, and its path. Not your wallet, your wealth or your other gifts." until={made.expiresAt} />}
      {made && <div className="note">Copy it now: WhiteDon keeps only a fingerprint of it and cannot show it again.</div>}
      {links.length > 0 && (
        <ul className="note" style={{ margin: 0, paddingLeft: 18 }}>
          {links.map((l) => (
            <li key={l.id}>
              Made {new Date(l.createdAt * 1000).toLocaleDateString("en-GB")} · {l.revoked ? "turned off" : l.expiresAt <= now ? "expired" : `works until ${new Date(l.expiresAt * 1000).toLocaleDateString("en-GB")}`}
              {!l.revoked && l.expiresAt > now && <> · <button className="x" style={{ background: "none", border: 0, padding: 0, cursor: "pointer" }} onClick={() => revoke(l.id)}>Turn off</button></>}
            </li>
          ))}
        </ul>
      )}
      {err && <div className="note" style={{ color: "var(--warn)" }}>{err}</div>}
    </details>
  );
}
