"use client";
// Delivery witness: a desk-verified headman, principal or similar confirms in their own wallet that a
// paid invoice's goods arrived, with the sha256 of a photo. This is what the campaign page calls
// "independently confirmed"; codes the charity hands out are shown as confirmed by the charity.
import { useState } from "react";
import Link from "next/link";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { explorer, usd } from "@/lib/chain";
import { useChain, refreshChain } from "@/lib/useChain";
import { programError } from "@/lib/errors";
import { isTestCampaign } from "@/lib/ownCampaign";
import { CONDITIONS, confirmDelivery, sha256 } from "@/lib/v6";
import { RegChip } from "@/components/Registry";
import { campaignName } from "@/components/Bits";
import { PayeeLabel } from "@/components/Rules";

export default function WitnessPage() {
  const { state } = useChain();
  const { connection } = useConnection();
  const wallet = useWallet();
  const me = wallet.publicKey?.toBase58();
  const mine = state?.registry?.witnesses.find((w) => w.wallet === me);
  // A sandbox witness only counts in test campaigns (the program refuses the rest), so only those are offered.
  const allowed = new Set((state?.campaigns ?? []).filter((c) => !mine?.sandbox || isTestCampaign(c, state?.registry)).map((c) => c.id));
  const paid = (state?.invoices ?? []).filter((i) => i.status === "paid" && allowed.has(i.campaign) && !i.deliveries?.some((d) => d.witness === me));
  const [pick, setPick] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [count, setCount] = useState(1);
  const [cond, setCond] = useState<(typeof CONDITIONS)[number]>("ok");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; tx?: string } | null>(null);
  const inv = paid.find((i) => i.pda === pick);

  async function submit() {
    if (!inv || !file) return;
    setBusy(true);
    setMsg(null);
    try {
      const tx = await confirmDelivery(connection, wallet, inv, await sha256(file), count, cond, state?.campaigns.find((c) => c.id === inv.campaign)?.rules?.independent);
      setMsg({ ok: true, text: "Delivery confirmed on Solana. Keep the photo: anyone can check it against the hash with “Verify a file”.", tx });
      setPick("");
      await refreshChain();
    } catch (e) {
      setMsg({ ok: false, text: programError(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="section-title page-hero">
        <div>
          <h1 style={{ fontSize: 30 }}>Confirm that the goods arrived</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 740 }}>
            A delivery witness is someone the verification desk checked (a village headman, a school principal), registered by title and institution only. You
            confirm in your own wallet, with a photo of the goods: the photo stays with you, only its fingerprint (sha256) goes on chain. Donors then see
            &quot;independently confirmed&quot; on the campaign.
          </p>
        </div>
        <Link className="btn white" href="/registry">Registry</Link>
      </div>
      <div className="card pad grid" style={{ gap: 12, maxWidth: 720 }}>
        {!me && <div className="note">Connect your wallet (or pick the witness role in the <Link className="x" href="/sandbox">sandbox</Link>).</div>}
        {me && !mine && <div className="verdict hold">This wallet is not a delivery witness yet. <Link className="x" href="/registry">Apply in the registry →</Link></div>}
        {mine && (
          <>
            <div>You are <b>{mine.title}</b>, {mine.institution} ({mine.city}) <RegChip e={mine} /></div>
            {!mine.active && <div className="verdict hold">The desk has not verified you yet, so the program will refuse your confirmation.</div>}
            <label className="grid" style={{ gap: 4 }}>
              <span className="note">Which paid invoice did you receive?</span>
              <select className="input" value={pick} onChange={(e) => setPick(e.target.value)}>
                <option value="">Pick an invoice…</option>
                {paid.map((i) => <option key={i.pda} value={i.pda}>{campaignName(i.campaign)} · {i.description} · {usd(i.amount)}</option>)}
              </select>
            </label>
            {inv && <div className="note">Paid to <PayeeLabel payee={inv.payee} reg={state?.registry} /></div>}
            <label className="grid" style={{ gap: 4 }}>
              <span className="note">Photo of the goods (stays on your device; only its hash is sent)</span>
              <input type="file" accept="image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
            <div className="row" style={{ gap: 12, flexWrap: "wrap" }}>
              <label className="row" style={{ gap: 6 }}><span className="note">How many?</span><input className="input" style={{ width: 100 }} type="number" min={1} value={count} onChange={(e) => setCount(Math.max(1, Number(e.target.value)))} /></label>
              {CONDITIONS.map((c) => <button key={c} className={`btn sm ${cond === c ? "" : "ghost"}`} onClick={() => setCond(c)}>{c === "ok" ? "Good condition" : c === "partial" ? "Some missing" : "Damaged"}</button>)}
            </div>
            <button className="btn" disabled={busy || !inv || !file || !mine.active} onClick={submit}>{busy ? "Signing…" : "Confirm delivery in my wallet"}</button>
          </>
        )}
        {msg && <div className={`verdict ${msg.ok ? "fair" : "hold"}`}>{msg.text} {msg.tx && <a className="x" href={explorer("tx", msg.tx)} target="_blank" rel="noreferrer">See it on Solana ↗</a>}</div>}
      </div>
    </>
  );
}
