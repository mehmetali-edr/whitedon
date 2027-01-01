"use client";
// B3: receipt share links for one payment: made by the owner, revocable, previews only with consent.
import { useEffect, useState } from "react";
import { SharePanel } from "@/components/ShareTrack";

type Share = { token: string; previewConsent: boolean; createdAt: number };

export default function ReceiptShares({ id, title, origin }: { id: string; title: string; origin: string }) {
  const [shares, setShares] = useState<Share[] | null>(null);
  const [consent, setConsent] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const call = async (body: object) => {
    setBusy(true);
    const j = await fetch(`/api/payments/${encodeURIComponent(id)}/share`, { method: "POST", body: JSON.stringify(body) }).then((r) => r.json()).catch(() => ({ error: "The server could not be reached." }));
    setBusy(false);
    if (j.error) return setErr(j.error);
    setErr(null);
    setShares(j.shares);
  };
  useEffect(() => { call({ action: "list" }); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const last = shares?.[shares.length - 1];
  return (
    <div className="grid" style={{ gap: 8 }}>
      <div className="note">This page&apos;s own address is your private tracking link: keep it. To show the payment to someone, make a share link instead; you can revoke it any time.</div>
      <label className="row note" style={{ gap: 8 }}><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> Let link previews in chat apps name the campaign and the amount</label>
      <button className="btn ghost sm" style={{ justifySelf: "start" }} disabled={busy} onClick={() => call({ action: "create", consent })}>Make a share link</button>
      {last && <SharePanel url={`${origin}/pay-card/s/${last.token}`} title={title} quiet={!last.previewConsent} sees="this test payment: the campaign, the amount, how it was paid and each step. No tracking id, wallet, contact or other gifts." />}
      {!!shares?.length && (
        <ul className="note" style={{ margin: 0, paddingLeft: 18 }}>
          {shares.map((s) => <li key={s.token}><span className="mono">/pay-card/s/{s.token}</span> · preview {s.previewConsent ? "names the gift" : "generic"} · <button className="btn ghost sm" disabled={busy} onClick={() => call({ action: "revoke", token: s.token })}>Revoke</button></li>)}
        </ul>
      )}
      {err && <div className="note" style={{ color: "var(--warn)" }}>{err}</div>}
    </div>
  );
}
