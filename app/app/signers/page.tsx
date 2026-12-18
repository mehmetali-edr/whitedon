"use client";
import { useCallback, useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import Stamp, { type StampData } from "@/components/Stamp";
import { SIGNER_ROLES } from "@/lib/catalog";
import { CHAIN, requiredApprovals, short, usd } from "@/lib/chain";
import { useChain, refreshChain } from "@/lib/useChain";
import { AddrLink, StatusChip, TxLink, ago, campaignName } from "@/components/Bits";
import { MultisigFlow, SIGNER_THEME, SignerIcon } from "@/components/SignerIcons";

const ROLE_NOTES = [
  "Works on the ground with the organiser. Confirms goods were delivered.",
  "Checks invoices, prices and supplier details against the books.",
  "Speaks for the community the campaign serves.",
];

export default function Signers() {
  const [stamp, setStamp] = useState<StampData>(null);
  const clearStamp = useCallback(() => setStamp(null), []);
  const { state } = useChain();
  const [who, setWho] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; sig?: string } | null>(null);
  const key = CHAIN.signers[who] ?? "";
  const { publicKey } = useWallet();
  const mineIdx = publicKey ? CHAIN.signers.indexOf(publicKey.toBase58()) : -1;
  useEffect(() => {
    if (mineIdx >= 0) setWho(mineIdx);
  }, [mineIdx]);

  const invs = state?.invoices ?? [];
  const queue = invs.filter((i) => i.status === "pending" && !i.withdrawn && !i.approvals.includes(who));
  const history = invs.filter((i) => i.approvals.includes(who) || i.vetoedBy === key);
  const vetoes = invs.filter((i) => i.vetoedBy === key).length;

  async function act(invoice: string, action: "approve" | "veto") {
    setBusy(invoice + action);
    setMsg(null);
    try {
      const r = await fetch("/api/sign", { method: "POST", body: JSON.stringify({ invoice, signer: who, action }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      setMsg({ ok: true, text: action === "veto" ? "Vetoed. Funds stay in the vault." : j.paid ? "Approved. That was the last signature, so the supplier was paid." : "Approval recorded.", sig: j.sig });
      const inv = invs.find((i) => i.pda === invoice);
      if (inv) setStamp({ kind: action === "veto" ? "veto" : j.paid ? "paid" : "approved", amount: usd(inv.amount), line: inv.description, sig: j.sig });
      await refreshChain();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <Stamp data={stamp} onDone={clearStamp} />
      <div className="section-title page-hero">
        <div>
          <span className="eyebrow">Signer panel</span>
          <h1 style={{ fontSize: 30 }}>Sign as one of the vault keyholders</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 680 }}>
            Every campaign vault has three independent signers. Pick a role card to act as that signer. On devnet their keys are held by the server so you can try each role; if your connected wallet is one of the signer keys, its card is picked for you.
          </p>
        </div>
      </div>

      <section className="badge-stage signer-stage">
        <MultisigFlow />
        <div className="signer-grid" role="group" aria-label="Choose the signer role to act as">
          {SIGNER_ROLES.map((r, i) => (
            <button key={r} type="button" aria-pressed={who === i} className={`bcard signer-card ${who === i ? "on" : ""}`} style={{ ["--tint" as string]: SIGNER_THEME[i].tint }} onClick={() => setWho(i)}>
              <div className="borb small"><SignerIcon i={i} /></div>
              <h3>{r}</h3>
              <span className="btag">{SIGNER_THEME[i].tag}</span>
              <span className="bnote">{ROLE_NOTES[i]}</span>
              <span className="bnote mono">{short(CHAIN.signers[i] ?? "")}</span>
              {mineIdx === i && <span className="chip ok mine">Your wallet</span>}
              {who === i && <span className="blevel">Signing as</span>}
            </button>
          ))}
        </div>
      </section>

      <div className="c-grid" style={{ marginTop: 0 }}>
        <div className="grid">
          <div className="card pad">
            <div className="row between" style={{ marginBottom: 6 }}>
              <h2 style={{ fontSize: 19 }}>Waiting for your signature</h2>
              <span className="chip warn">{queue.length}</span>
            </div>
            {queue.length === 0 && <div className="note">Nothing waiting. Nice work.</div>}
            {queue.map((inv) => {
              const c = state!.campaigns.find((x) => x.id === inv.campaign)!;
              const need = requiredApprovals(c, inv);
              return (
                <div className="li" key={inv.pda}>
                  <div>
                    <b>{inv.description}</b> · {usd(inv.amount)}
                    <div className="note">
                      {campaignName(inv.campaign)} · {inv.audited ? `AI risk ${inv.aiScore}/100${inv.aiHeld ? " · HELD, needs all signers" : ""}` : "not audited yet"} · {inv.approvals.length}/{need} approvals · {ago(inv.time)}
                    </div>
                    {inv.note && <div className="note" style={{ color: inv.aiHeld ? "var(--bad)" : "var(--ok)" }}>{inv.note.verdict}</div>}
                  </div>
                  <div className="row">
                    <button className="btn ok sm" disabled={busy !== null} onClick={() => act(inv.pda, "approve")}>Approve</button>
                    <button className="btn danger sm" disabled={busy !== null} onClick={() => act(inv.pda, "veto")}>Veto</button>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="card pad">
            <h2 style={{ fontSize: 19, marginBottom: 6 }}>Your decisions</h2>
            {history.length === 0 && <div className="note">No decisions yet.</div>}
            {history.map((inv) => (
              <div className="li" key={inv.pda}>
                <div>
                  <b>{inv.description}</b>
                  <div className="note">{campaignName(inv.campaign)} · {usd(inv.amount)} · you {inv.vetoedBy === key ? "vetoed" : "approved"}</div>
                </div>
                <StatusChip inv={inv} />
              </div>
            ))}
          </div>
        </div>
        <aside className="card pad grid" style={{ gap: 12, position: "sticky", top: 90 }}>
          <h3 style={{ fontSize: 18 }}>{SIGNER_ROLES[who]}</h3>
          <div className="row between"><span className="note">Key</span>{key && <AddrLink addr={key}>{short(key)}</AddrLink>}</div>
          <div className="row between"><span className="note">Approvals given</span><b>{history.length - vetoes}</b></div>
          <div className="row between"><span className="note">Vetoes</span><b>{vetoes}</b></div>
          <div className="note">Rules enforced by the program: 2 of 3 signatures to pay, all 3 when the AI Auditor holds an invoice, and one veto ends it.</div>
          {msg && <div className={`verdict ${msg.ok ? "fair" : "hold"}`}>{msg.text} {msg.sig && <TxLink sig={msg.sig} />}</div>}
        </aside>
      </div>
    </>
  );
}
