"use client";
// Charity panel: on-chain rules of a campaign the connected wallet runs (v5): a deadline after which
// general gifts can be taken back (unused zakat stays held), how long the AI Auditor may take, the disaster fast path caps,
// and closing the campaign. Every change is signed by the campaign authority's own wallet.
import { useEffect, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { DEFAULT_AUDIT_TIMEOUT, ended, fundOf, usd, type CampaignView } from "@/lib/chain";
import { refreshChain } from "@/lib/useChain";
import { closeCampaign, configure } from "@/lib/v5";
import { TxLink, campaignName } from "./Bits";

const toLocal = (s: number) => (s ? new Date(s * 1000 - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "");

export default function CampaignRules({ campaigns }: { campaigns: CampaignView[] }) {
  const { connection } = useConnection();
  const wallet = useWallet();
  const me = wallet.publicKey?.toBase58() ?? "";
  const mine = campaigns.filter((c) => c.authority === me);
  const [id, setId] = useState<number>(0);
  const c = mine.find((x) => x.id === id) ?? mine[0];
  const [f, setF] = useState({ deadline: "", minutes: DEFAULT_AUDIT_TIMEOUT / 60, fastCap: 0, fastDailyCap: 0 });
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; sig?: string } | null>(null);
  useEffect(() => {
    if (!c) return;
    setF({ deadline: toLocal(c.ext?.deadline ?? 0), minutes: Math.round((c.ext?.auditTimeout ?? DEFAULT_AUDIT_TIMEOUT) / 60), fastCap: c.ext?.fastCap ?? 0, fastDailyCap: c.ext?.fastDailyCap ?? 0 });
  }, [c?.id, c?.ext]); // eslint-disable-line react-hooks/exhaustive-deps

  async function run(key: string, fn: () => Promise<string>, ok: string) {
    setBusy(key);
    setMsg(null);
    try {
      const sig = await fn();
      setMsg({ ok: true, text: ok, sig });
      await refreshChain();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="card pad grid" style={{ gap: 10 }}>
      <h2 style={{ fontSize: 19 }}>Campaign rules on chain</h2>
      <div className="note">A deadline (after it, general gifts can be taken back; unused zakat stays held, releasing it is not built yet), how long the AI Auditor may take before an invoice needs every signer, and a small disaster fast path that one signer can pay at once. The program enforces all of it; the caps can never exceed $500 per invoice and $2,000 a day.</div>
      {!c ? (
        <div className="note">Connect the wallet that runs a campaign (its on-chain authority) to change its rules. In the <a className="x" href="/sandbox">role sandbox</a>, pick the charity role.</div>
      ) : ended(c) ? (
        <div className="verdict hold">{campaignName(c.id)} has {c.ext?.closed ? "been closed" : "passed its deadline"}. Nothing more is paid out and no new gifts are taken. Left in the vault: {usd(fundOf(c).vault, 2)} ({usd(fundOf(c).refunded, 2)} returned so far).{fundOf(c).zakatHeld === null ? " The zakat ledger could not be read, so how much of it is unused zakat is not known yet." : fundOf(c).zakatHeld! > 0 ? ` Of it, ${usd(fundOf(c).zakatHeld!, 2)} is unused zakat. Unused zakat stays held; releasing it is not built yet. General gifts are refundable.` : " General gifts go back to donors pro rata."}</div>
      ) : (
        <>
          {mine.length > 1 && (
            <select className="input" style={{ maxWidth: 320 }} value={c.id} onChange={(e) => setId(Number(e.target.value))}>
              {mine.map((x) => <option key={x.id} value={x.id}>{campaignName(x.id)}</option>)}
            </select>
          )}
          <label className="row between" style={{ gap: 12 }}><span>Deadline (optional)</span><input className="input" style={{ maxWidth: 230 }} type="datetime-local" value={f.deadline} onChange={(e) => setF({ ...f, deadline: e.target.value })} /></label>
          <label className="row between" style={{ gap: 12 }}><span>AI Auditor timeout (minutes, 1 to 2,880)</span><input className="input" style={{ maxWidth: 130 }} type="number" min={1} max={2880} value={f.minutes} onChange={(e) => setF({ ...f, minutes: Number(e.target.value) })} /></label>
          <label className="row between" style={{ gap: 12 }}><span>Fast path: max per invoice ($, 0 = off)</span><input className="input" style={{ maxWidth: 130 }} type="number" min={0} max={500} value={f.fastCap} onChange={(e) => setF({ ...f, fastCap: Number(e.target.value) })} /></label>
          <label className="row between" style={{ gap: 12 }}><span>Fast path: max per day ($)</span><input className="input" style={{ maxWidth: 130 }} type="number" min={0} max={2000} value={f.fastDailyCap} onChange={(e) => setF({ ...f, fastDailyCap: Number(e.target.value) })} /></label>
          <div className="row wrap" style={{ gap: 8 }}>
            <button className="btn sm" disabled={busy !== null} onClick={() => run("cfg", () => configure(connection, wallet, c, {
              deadline: f.deadline ? Math.floor(new Date(f.deadline).getTime() / 1000) : 0,
              auditTimeout: Math.round(f.minutes * 60),
              fastCap: f.fastCap,
              fastDailyCap: Math.max(f.fastCap, f.fastDailyCap),
            }), "Rules saved on chain.")}>{busy === "cfg" ? "Waiting for your wallet…" : "Save rules (sign)"}</button>
            <button className="btn danger sm" disabled={busy !== null} onClick={() => {
              if (confirm(`Close ${campaignName(c.id)}? Pending invoices can no longer be paid. General gifts are refundable; unused zakat stays held, releasing it is not built yet. This cannot be undone.`))
                run("close", () => closeCampaign(connection, wallet, c), "Campaign closed. Donors can take back their general gifts on My giving; unused zakat stays held.");
            }}>Close the campaign</button>
          </div>
        </>
      )}
      {msg && <div className={`verdict ${msg.ok ? "fair" : "hold"}`}>{msg.text} {msg.sig && <TxLink sig={msg.sig} />}</div>}
    </div>
  );
}
