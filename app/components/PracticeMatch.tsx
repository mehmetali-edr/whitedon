"use client";
// G (R02): count a completed AED test payment made as zakat toward the practice (demo) zakat period.
// Shown only to the browser that made the payment. It stays a separate payment until the signed-in
// wallet signs the match record; test money never reaches a personal period.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import bs58 from "bs58";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { useSession } from "@/lib/useSession";
import { filsText } from "@/lib/payments/model";
import { usd } from "@/lib/chain";

type Match = { period: string; usdCents: number; aedFils: number; peg: number; at: number; corrections: { id: string; kind: string; usdCents: number }[] };

export default function PracticeMatch({ id, completed }: { id: string; completed: boolean }) {
  const { publicKey, signMessage } = useWallet();
  const { setVisible } = useWalletModal();
  const sess = useSession();
  const [match, setMatch] = useState<Match | null | undefined>(undefined);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  // a payment larger than what is left of the practice period: said before signing, and confirmed
  const [over, setOver] = useState<{ overCents: number; remainingCents: number } | null>(null);
  const [overOk, setOverOk] = useState(false);
  const w = publicKey?.toBase58() ?? "";

  const call = useCallback(async (body: object) => {
    const r = await fetch(`/api/payments/${encodeURIComponent(id)}/zakat-match`, { method: "POST", body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({ error: "The server could not be reached." }));
    if (!r.ok || j.error) throw new Error(j.error ?? "The server could not be reached.");
    return j;
  }, [id]);
  useEffect(() => { call({ action: "status" }).then((j) => setMatch(j.match)).catch(() => setMatch(null)); }, [call]);

  const count = async () => {
    setMsg("");
    if (!w) return setVisible(true);
    setBusy(true);
    try {
      if (!sess.active) await sess.signIn();
      const d = await call({ action: "draft", wallet: w });
      if (d.overCents > 0 && !overOk) { setOver({ overCents: d.overCents, remainingCents: d.remainingCents }); return; }
      if (!signMessage) throw new Error("This wallet cannot sign messages.");
      const signature = bs58.encode(await signMessage(new TextEncoder().encode(d.message)));
      const j = await call({ action: "match", wallet: w, signature, overpay: overOk });
      setMatch(j.match);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (match === undefined) return null;
  const corrected = (match?.corrections ?? []).reduce((t, c) => t + c.usdCents, 0);
  return (
    <section className="card pad grid" style={{ gap: 8, marginTop: 16 }}>
      <div className="row between"><h2 style={{ fontSize: 19 }}>Zakat period</h2><span className="chip warn">Practice only</span></div>
      {match ? (
        <>
          <div className="note">Counted toward your practice period: {filsText(match.aedFils)} = <b>{usd(match.usdCents / 100, 2)}</b> at the fixed rate of {match.peg} dirhams per dollar. This receipt is unchanged; the match is its own record, signed by your wallet.</div>
          {match.corrections.map((c) => <div key={c.id} className="note">Correction · {c.kind === "chargeback" ? "chargeback" : c.kind === "refund" ? "refunded in full" : "partly refunded"}: {usd(c.usdCents / 100, 2)} put back on what is left of the practice period.</div>)}
          {corrected > 0 && <div className="note">Still counted: {usd(Math.max(0, match.usdCents - corrected) / 100, 2)}.</div>}
          <Link className="x" href="/zakat/wallet">Open the practice period →</Link>
        </>
      ) : (
        <>
          <div className="note">This payment stays separate. It is test money, so it can count only toward your practice (demo) period in the zakat wallet, never a personal one. Your wallet signs the match; this receipt is not changed.</div>
          <button className="btn ghost sm" style={{ justifySelf: "start" }} disabled={busy || !completed} onClick={count}>{!w ? "Connect wallet" : busy ? "Waiting for your wallet…" : "Count it toward my practice period"}</button>
          {over && <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={overOk} onChange={(e) => setOverOk(e.target.checked)} /><span className="note">Only {usd(over.remainingCents / 100, 2)} is left of the practice period, so this payment is {usd(over.overCents / 100, 2)} more than that. Count it anyway.</span></label>}
          {!completed && <div className="note">Only a completed payment can count toward a period.</div>}
          {msg && <p role="alert" className="note" style={{ color: "var(--warn)" }}>{msg}</p>}
        </>
      )}
    </section>
  );
}
