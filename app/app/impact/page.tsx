"use client";
import { KIND_LABEL } from "@/lib/faith";
import { useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { metaById } from "@/lib/catalog";
import { seatLabel } from "@/lib/ownCampaign";
import { ended, refundShare, short, usd, type ChainState } from "@/lib/chain";
import { useChain, refreshChain } from "@/lib/useChain";
import { claimRefund } from "@/lib/v5";
import SpentBell from "@/components/SpentBell";
import { TxLink } from "@/components/Bits";
import { AddrLink, ago, campaignName } from "@/components/Bits";
import ReceiptButton from "@/components/ReceiptButton";
import PublicImpact from "@/components/PublicImpact";
import { hidden, useQuiet } from "@/lib/quiet";

const readWallet = () => new URLSearchParams(window.location.search).get("wallet") ?? "";

/** Splits each gift pro rata over the invoices its campaign has paid. */
function impactFor(state: ChainState, wallet: string) {
  return state.donations
    .filter((d) => d.donor === wallet)
    .map((d) => {
      const c = state.campaigns.find((x) => x.id === d.campaign)!;
      const share = c && c.raised > 0 ? d.amount / c.raised : 0;
      const invs = state.invoices.filter((i) => i.campaign === d.campaign);
      const paid = invs.filter((i) => i.status === "paid").map((i) => ({ inv: i, part: i.amount * share }));
      const used = paid.reduce((s, p) => s + p.part, 0);
      // A vetoed invoice can be larger than the vault; never "protect" more than the gift still holds.
      let room = Math.max(0, d.amount - used);
      const blocked = invs
        .filter((i) => i.status === "vetoed")
        .map((i) => {
          const part = Math.min(i.amount * share, room);
          room -= part;
          return { inv: i, part };
        })
        .filter((b) => b.part > 0);
      return { d, c, share, paid, blocked, used, waiting: Math.max(0, d.amount - used) };
    });
}

export default function Impact() {
  const { state } = useChain();
  const wallet0 = useWallet();
  const { publicKey } = wallet0;
  const { connection } = useConnection();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; sig?: string } | null>(null);
  const { setVisible } = useWalletModal();
  const param = useSyncExternalStore(() => () => {}, readWallet, () => "");
  const wallet = param || publicKey?.toBase58() || "";
  const quiet = useQuiet();
  const viewer = publicKey?.toBase58();
  // quiet gifts show only to their own giver
  const rows = useMemo(() => (state && wallet ? impactFor(state, wallet).filter((r) => !hidden(quiet, r.d, viewer)) : []), [state, wallet, quiet, viewer]);
  const total = rows.reduce((s, r) => s + r.d.amount, 0);
  const used = rows.reduce((s, r) => s + r.used, 0);
  const refunded = rows.reduce((s, r) => s + (r.d.refund?.amount ?? 0), 0);
  const blocked = rows.reduce((s, r) => s + r.blocked.reduce((a, b) => a + b.part, 0), 0);

  return (
    <>
      <div className="section-title page-hero">
        <div>
          <h1 style={{ fontSize: 30 }}>Where your gifts went</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 680 }}>
            Each gift is shared out over the invoices its campaign has paid, in proportion to your part of everything raised. You can see who approved each payout and what the AI Auditor stopped.
          </p>
        </div>
        {wallet && <span className="chip brand mono">{short(wallet)}</span>}
      </div>

      {!wallet && (
        <div className="card pad row between wrap">
          <span>Connect your wallet to see your donations.</span>
          <button className="btn" onClick={() => setVisible(true)}>Connect Phantom</button>
        </div>
      )}
      {wallet && state && rows.length === 0 && (
        <div className="card pad">No donations from this wallet yet. <Link className="x" href="/#campaigns">Pick a campaign</Link></div>
      )}

      {state && wallet && <SpentBell state={state} wallet={wallet} />}
      {msg && <div className={`verdict ${msg.ok ? "fair" : "hold"}`} style={{ marginTop: 12 }}>{msg.text} {msg.sig && <TxLink sig={msg.sig} />}</div>}

      {rows.length > 0 && (
        <div className="cards" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}>
          <div className="card pad stat"><b>{usd(total, 2)}</b><span>given in {rows.length} donation{rows.length > 1 ? "s" : ""}</span></div>
          <div className="card pad stat"><b style={{ color: "var(--ok)" }}>{usd(used, 2)}</b><span>already spent on approved invoices</span></div>
          <div className="card pad stat"><b>{usd(Math.max(0, total - used - refunded), 2)}</b><span>{refunded > 0 ? `waiting safely in vaults · ${usd(refunded, 2)} returned to you` : "waiting safely in vaults"}</span></div>
          <div className="card pad stat"><b style={{ color: "var(--bad)" }}>{usd(blocked, 2)}</b><span>your share of invoices stopped by veto</span></div>
        </div>
      )}

      <div className="grid" style={{ marginTop: 20 }}>
        {rows.map(({ d, c, share, paid, blocked: bl, waiting }) => {
          const meta = metaById(d.campaign);
          return (
            <div className="card pad grid" key={d.pda} style={{ gap: 12 }}>
              <div className="row between wrap">
                <div className="row">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {meta && <img src={meta.photo} alt="" style={{ width: 52, height: 52, borderRadius: 14, objectFit: "cover" }} />}
                  <div>
                    <b>{usd(d.amount, 2)} to {campaignName(d.campaign)}</b>
                    <div className="note">{ago(d.time)} · receipt <AddrLink addr={d.pda}>{short(d.pda)}</AddrLink> · {(share * 100).toFixed(2)}% of the campaign · <Link className="x" href={"/track/" + d.pda}>Track →</Link> · <ReceiptButton receipt={d.pda} /></div>
                  </div>
                </div>
                {d.kindId > 0 ? <span className="chip brand">{KIND_LABEL[d.kindId]?.en ?? "Faith gift"}</span> : <span className="chip">Gift</span>}
              </div>
              {paid.map(({ inv, part }) => (
                <div className="li" key={inv.pda}>
                  <div>
                    <b>{usd(part, 2)}</b> → {inv.description}
                    <div className="note">
                      AI risk {inv.aiScore}/100 · approved by {inv.approvals.map((i) => (c?.rules && c.signers[i] === c.rules.independent ? "the independent signer" : c ? seatLabel(c, i) : `signer ${i + 1}`)).join(", ")} · supplier <span className="mono">{short(inv.payee)}</span>
                    </div>
                  </div>
                  <span className="chip ok">Paid</span>
                </div>
              ))}
              {bl.map(({ inv, part }) => (
                <div className="li" key={inv.pda}>
                  <div>
                    <b>{usd(part, 2)}</b> protected · {inv.description}
                    <div className="note">Held by the AI Auditor (risk {inv.aiScore}/100) and vetoed. This money stayed in the vault.</div>
                  </div>
                  <span className="chip bad">Stopped</span>
                </div>
              ))}
              {c && ended(c) ? (() => {
                const vaultNow = Math.max(0, c.raised - c.spent - (c.ext?.refunded ?? 0));
                const back = refundShare(c, d, vaultNow);
                const own = publicKey?.toBase58() === d.donor;
                return (
                  <div className="verdict fair row between wrap" style={{ gap: 8 }}>
                    <span>
                      {c.ext?.closed ? "This campaign was closed" : "This campaign passed its deadline"}: what is left in the vault goes back to donors, in proportion to what each gave.
                      {d.refund ? <> You took back <b>{usd(d.refund.amount, 2)}</b> {ago(d.refund.at)}.</> : <> Your share: <b>{usd(back, 2)}</b>.</>}
                    </span>
                    {!d.refund && back > 0 && (own
                      ? <button className="btn sm" disabled={busy !== null} onClick={async () => {
                          setBusy(d.pda); setMsg(null);
                          try { const sig = await claimRefund(connection, wallet0, c, d); setMsg({ ok: true, text: `Refund of about ${usd(back, 2)} sent back to your wallet by the program.`, sig }); await refreshChain(); }
                          catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setBusy(null); }
                        }}>{busy === d.pda ? "Waiting for your wallet…" : `Take back ${usd(back, 2)}`}</button>
                      : <span className="note">Connect the wallet that gave this to claim it.</span>)}
                  </div>
                );
              })() : <div className="note">{usd(waiting, 2)} of this gift is still in the vault, waiting for the next audited invoice.</div>}
            </div>
          );
        })}
      </div>
      <PublicImpact />
    </>
  );
}
