"use client";
import { KIND_LABEL } from "@/lib/faith";
import { useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { metaById } from "@/lib/catalog";
import { seatLabel } from "@/lib/ownCampaign";
import { short, usd } from "@/lib/chain";
import { fundTotals, giftUses } from "@/lib/fundAccounting";
import { refundStatus } from "@/lib/refundEligibility";
import { useChain, refreshChain } from "@/lib/useChain";
import { claimRefund } from "@/lib/v5";
import SpentBell from "@/components/SpentBell";
import { TxLink } from "@/components/Bits";
import { AddrLink, ago, campaignName } from "@/components/Bits";
import ReceiptButton from "@/components/ReceiptButton";
import PublicImpact from "@/components/PublicImpact";
import { hidden, useQuiet } from "@/lib/quiet";

const readWallet = () => new URLSearchParams(window.location.search).get("wallet") ?? "";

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
  const rows = useMemo(() => (state && wallet ? giftUses(state, wallet).filter((r) => !hidden(quiet, r.d, viewer)).map((u) => ({ ...u, c: state.campaigns.find((x) => x.id === u.d.campaign) })) : []), [state, wallet, quiet, viewer]);
  const total = rows.reduce((s, r) => s + r.d.amount, 0);
  // estimates per gift (lib/fundAccounting); a gift whose fund cannot be estimated is left out, and said so
  const c2 = (n: number) => Math.round(n * 100);
  const used = rows.reduce((s, r) => s + c2(r.used ?? 0), 0) / 100;
  const refunded = rows.reduce((s, r) => s + c2(r.refunded), 0) / 100;
  const left = rows.reduce((s, r) => s + c2(r.left ?? 0), 0) / 100;
  const unknown = rows.filter((r) => r.used === null);
  const blocked = rows.reduce((s, r) => s + r.blocked.reduce((a, b) => a + c2(b.part), 0), 0) / 100;

  return (
    <>
      <div className="section-title page-hero">
        <div>
          <h1 style={{ fontSize: 30 }}>Where your gifts went</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 680 }}>
            Zakat and other gifts are kept apart, as the program keeps them: zakat only pays invoices tagged for zakat recipients. The campaign totals below are read from Solana. What your own gift paid for is an estimate: each payout is shared among the gifts of its fund that were already in the vault, so a later gift never takes a share of an earlier payout.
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
          <div className="card pad stat"><b style={{ color: "var(--ok)" }}>{usd(used, 2)}</b><span>estimated spent on approved invoices{unknown.length ? ` · ${unknown.length} gift${unknown.length > 1 ? "s" : ""} not estimated` : ""}</span></div>
          <div className="card pad stat"><b>{usd(left, 2)}</b><span>{refunded > 0 ? `estimated still in vaults · ${usd(refunded, 2)} returned to you` : "estimated still in vaults"}</span></div>
          <div className="card pad stat"><b style={{ color: "var(--bad)" }}>{usd(blocked, 2)}</b><span>your share of invoices stopped by veto</span></div>
        </div>
      )}

      <div className="grid" style={{ marginTop: 20 }}>
        {rows.map(({ d, c, fund, paid, blocked: bl, left: waiting, reason }) => {
          const meta = metaById(d.campaign);
          const f = c ? fundTotals(c, state?.donations ?? []) : null;
          const ff = f ? (fund === "zakat" ? f.zakat : f.general) : null;
          return (
            <div className="card pad grid" key={d.pda} style={{ gap: 12 }}>
              <div className="row between wrap">
                <div className="row">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {meta && <img src={meta.photo} alt="" style={{ width: 52, height: 52, borderRadius: 14, objectFit: "cover" }} />}
                  <div>
                    <b>{usd(d.amount, 2)} to {campaignName(d.campaign)}</b>
                    <div className="note">{ago(d.time)} · receipt <AddrLink addr={d.pda}>{short(d.pda)}</AddrLink> · <Link className="x" href={"/track/" + d.pda}>Track →</Link> · <ReceiptButton receipt={d.pda} /></div>
                  </div>
                </div>
                {d.kindId > 0 ? <span className="chip brand">{KIND_LABEL[d.kindId]?.en ?? "Faith gift"}</span> : <span className="chip">Gift</span>}
              </div>
              {ff && (
                <div className="note">
                  Verified on Solana for this campaign: {fund === "zakat" ? "zakat" : "general gifts"} {usd(ff.raised, 2)} given, {ff.spent === null ? "spent not known (the zakat ledger could not be read)" : `${usd(ff.spent, 2)} spent`}{ff.refunded ? `, ${usd(ff.refunded, 2)} refunded` : ""}{ff.left === null ? "" : `, ${usd(ff.left, 2)} left`}.
                  {fund === "zakat" ? " Zakat only pays invoices tagged for zakat recipients (the zakat ledger)." : " Untagged invoices are paid from these gifts only."}
                  {f?.mismatch ? " The campaign figures do not add up: shown for review." : ""}
                </div>
              )}
              {paid === null && <div className="verdict hold">No estimate for this gift: {reason}. Nothing is shown as spent until it can be checked.</div>}
              {paid && paid.length === 0 && <div className="note">{fund === "zakat" ? "None of this zakat has been spent yet." : "Nothing of this gift has been spent yet."}</div>}
              {(paid ?? []).map(({ inv, part }) => (
                <div className="li" key={inv.pda}>
                  <div>
                    <b>≈ {usd(part, 2)}</b> → {inv.description}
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
              {c && c.ext && refundStatus(c, d).status !== "campaign_active" ? (() => {
                const rf = refundStatus(c, d);
                const own = publicKey?.toBase58() === d.donor;
                return (
                  <div className={`verdict ${rf.status === "held_for_review" || rf.status === "unknown" ? "hold" : "fair"} row between wrap`} style={{ gap: 8 }}>
                    <span>
                      {c.ext?.closed ? "This campaign was closed" : "This campaign passed its deadline"}.{" "}
                      {rf.status === "already_refunded" && d.refund ? <>You took back <b>{usd(d.refund.amount, 2)}</b> {ago(d.refund.at)}.</>
                        : rf.status === "held_for_review" ? <><b>{rf.reason}</b> It is not refunded by formula; the charity decides with qualified advice.</>
                        : rf.status === "eligible" ? <>What is left of the general gifts goes back to their donors. Your share: <b>{usd(rf.amount ?? 0, 2)}</b>.</>
                        : rf.reason}
                    </span>
                    {rf.status === "eligible" && (own
                      ? <button className="btn sm" disabled={busy !== null} onClick={async () => {
                          setBusy(d.pda); setMsg(null);
                          try { const sig = await claimRefund(connection, wallet0, c, d); setMsg({ ok: true, text: `Refund of ${usd(rf.amount ?? 0, 2)} sent back to your wallet by the program.`, sig }); await refreshChain(); }
                          catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setBusy(null); }
                        }}>{busy === d.pda ? "Waiting for your wallet…" : `Take back ${usd(rf.amount ?? 0, 2)}`}</button>
                      : <span className="note">Connect the wallet that gave this to claim it.</span>)}
                  </div>
                );
              })() : waiting === null ? null : <div className="note">{usd(waiting, 2)} of this gift is estimated to be still in the vault, waiting for {fund === "zakat" ? "an invoice tagged for zakat recipients" : "the next audited invoice"}.</div>}
            </div>
          );
        })}
      </div>
      <PublicImpact />
    </>
  );
}
