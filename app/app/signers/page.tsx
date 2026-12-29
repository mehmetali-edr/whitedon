"use client";
import RoleGate from "@/components/RoleGate";
import { useCallback, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { signReview } from "@/lib/signReview";
import { approveProposal, fastPay, propose } from "@/lib/v5";
import { acceptSeat } from "@/lib/v6";
import { programError } from "@/lib/errors";
import { ownRun, seatLabel } from "@/lib/ownCampaign";
import Stamp, { type StampData } from "@/components/Stamp";
import { SIGNER_ROLES } from "@/lib/catalog";
import { ended, requiredApprovals, short, timedOut, usd } from "@/lib/chain";
import { PAYOUT_LABEL, payoutState } from "@/lib/invoiceState";
import { useChain, refreshChain } from "@/lib/useChain";
import { AddrLink, StatusChip, TxLink, ago, campaignName } from "@/components/Bits";
import { MultisigFlow, SIGNER_THEME, SignerIcon } from "@/components/SignerIcons";
import { Glyph } from "@/components/Glyph";
import { ASNAF, zakatEligible } from "@/lib/zakat";

const ROLE_NOTES = [
  "Works on the ground with the organiser. Confirms goods were delivered.",
  "Checks invoices, prices and supplier details against the books.",
  "Speaks for the community the campaign serves.",
];

export default function SignersPage() {
  return (
    <RoleGate need="signer" title="Signer panel">
      <Signers />
    </RoleGate>
  );
}

function Signers() {
  const [stamp, setStamp] = useState<StampData>(null);
  const clearStamp = useCallback(() => setStamp(null), []);
  const { state } = useChain();
  const { connection } = useConnection();
  const wallet = useWallet();
  const me = wallet.publicKey?.toBase58() ?? "";
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; sig?: string } | null>(null);

  // The campaigns where the connected wallet is a signer, and its seat (0-2) on each.
  const seats = new Map((state?.campaigns ?? []).filter((c) => c.signers.includes(me)).map((c) => [c.id, c.signers.indexOf(me)]));
  // the named test roles belong to the sample campaigns; a charity's own signers are just signers
  const signs = (state?.campaigns ?? []).filter((c) => seats.has(c.id));
  const roleIdx = [...new Set(signs.filter((c) => !ownRun(c)).map((c) => seats.get(c.id)!))];
  const seatNames = [...new Set(signs.map((c) => seatLabel(c, seats.get(c.id)!)))];
  const key = me;
  const invs = (state?.invoices ?? []).filter((i) => seats.has(i.campaign));
  const queue = invs.filter((i) => i.status === "pending" && !i.withdrawn && !i.approvals.includes(seats.get(i.campaign)!));
  // fully approved, only the payout transaction is left: shown apart, with a safe way to finish it
  const ready = invs.filter((i) => !i.withdrawn && payoutState(state!.campaigns.find((x) => x.id === i.campaign)!, i) === "ready");
  async function payout(invoice: string) {
    setBusy(invoice + "payout");
    try {
      const j = await fetch("/api/payout", { method: "POST", body: JSON.stringify({ invoice }) }).then((r) => r.json());
      if (!j.ok) throw new Error(j.error);
      refreshChain();
    } catch (e) {
      alert(programError(e));
    } finally {
      setBusy(null);
    }
  }
  const history = invs.filter((i) => i.approvals.includes(seats.get(i.campaign)!) || i.vetoedBy === key);
  const vetoes = invs.filter((i) => i.vetoedBy === key).length;

  async function run(key: string, f: () => Promise<string>, ok: string) {
    setBusy(key);
    setMsg(null);
    try {
      const sig = await f();
      setMsg({ ok: true, text: ok, sig });
      await refreshChain();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }
  const myCampaigns = (state?.campaigns ?? []).filter((c) => seats.has(c.id) && !ended(c));
  const openProposals = (state?.proposals ?? []).filter((p) => !p.done && seats.has(p.campaign));
  // v6: campaigns where this wallet holds the independent seat
  const indepSeats = (state?.campaigns ?? []).filter((c) => c.rules?.independent === me);
  const [gov, setGov] = useState<{ campaign: number; old: string; next: string }>({ campaign: 0, old: "", next: "" });
  const govC = myCampaigns.find((c) => c.id === gov.campaign) ?? myCampaigns[0];

  async function act(invoice: string, action: "approve" | "veto") {
    setBusy(invoice + action);
    setMsg(null);
    try {
      const j = await signReview(connection, wallet, invoice, action);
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
          <h1 style={{ fontSize: 30 }}>Sign as one of the vault keyholders</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 680 }}>
            Every campaign vault has three signers, one of them the independent signer. You sign in your own wallet: the server only prepares the transaction, and the program checks on chain that your key is one of the campaign&apos;s signers. You are a signer on {seats.size} campaign{seats.size === 1 ? "" : "s"}.
          </p>
        </div>
      </div>

      <section className="badge-stage signer-stage">
        <MultisigFlow />
        {roleIdx.length > 0 && <div className="signer-grid" role="group" aria-label="The three signer seats">
          {SIGNER_ROLES.map((r, i) => (
            <div key={r} aria-current={roleIdx.includes(i) ? "true" : undefined} className={`bcard signer-card ${roleIdx.includes(i) ? "on" : ""}`} style={{ ["--tint" as string]: SIGNER_THEME[i].tint }}>
              <div className="borb small"><SignerIcon i={i} /></div>
              <h3>{r}</h3>
              <span className="btag">{SIGNER_THEME[i].tag}</span>
              <span className="bnote">{ROLE_NOTES[i]}</span>
              {roleIdx.includes(i) && <span className="chip ok mine">Your seat</span>}
            </div>
          ))}
        </div>}
      </section>

      <div className="c-grid" style={{ marginTop: 0 }}>
        <div className="grid">
          {indepSeats.length > 0 && (
            <div className="card pad grid" style={{ gap: 8 }}>
              <h2 style={{ fontSize: 19 }}>Your independent seats</h2>
              <div className="note">On these campaigns no payout can happen without your approval, and the other signers cannot vote you out.</div>
              {indepSeats.map((c) => (
                <div className="li" key={c.id}>
                  <span>{campaignName(c.id)}</span>
                  {c.rules!.accepted ? <span className="chip ok">✓ Seat accepted</span> : (
                    <button className="btn sm" disabled={busy !== null} onClick={() => run("seat" + c.id, () => acceptSeat(connection, wallet, c).catch((e) => { throw new Error(programError(e)); }), "You accepted the independent seat. Payouts on this campaign now need your approval.")}>Accept the seat</button>
                  )}
                </div>
              ))}
            </div>
          )}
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
                    <b>{inv.description}</b> · {usd(inv.amount)}{" "}
                    {zakatEligible(c.category) && (inv.asnaf ? <span className="chip ok">zakat · {ASNAF[inv.asnaf - 1]?.name}</span> : <span className="chip">not zakat: general gifts only</span>)}
                    <div className="note">
                      {campaignName(inv.campaign)} · {inv.audited ? `AI risk ${inv.aiScore}/100${inv.aiHeld ? " · HELD, needs all signers" : ""}` : "not audited yet"} · {inv.approvals.length}/{need} approvals{c.rules && !inv.approvals.includes(c.signers.indexOf(c.rules.independent)) ? " · needs the independent signer" : ""} · {ago(inv.time)}
                    </div>
                    {inv.note && <div className="note" style={{ color: inv.aiHeld ? "var(--bad)" : "var(--ok)" }}>{inv.note.verdict}</div>}
                    {timedOut(c, inv) && <div className="note" style={{ color: "var(--bad)" }}>The AI Auditor did not answer in time: this invoice can now be paid, but only with every signer.</div>}
                    {ended(c) && <div className="note" style={{ color: "var(--bad)" }}>This campaign has ended: the invoice can no longer be paid.</div>}
                  </div>
                  <div className="row">
                    {!ended(c) && !inv.aiHeld && !!c.ext?.fastCap && inv.amount <= c.ext.fastCap && (
                      <button className="btn sm" title={`Disaster fast path: one signer pays up to ${usd(c.ext.fastCap)} before the audit; the Auditor reviews it afterwards`} disabled={busy !== null}
                        onClick={() => run(inv.pda + "fast", () => fastPay(connection, wallet, c, inv), "Paid on the fast path. The AI Auditor reviews it now and the result is shown on the invoice.")}>
                        <Glyph name="bolt" size={13} /> Pay now
                      </button>
                    )}
                    <button className="btn ok sm" disabled={busy !== null} onClick={() => act(inv.pda, "approve")}>Approve</button>
                    <button className="btn danger sm" disabled={busy !== null} onClick={() => act(inv.pda, "veto")}>Veto</button>
                  </div>
                </div>
              );
            })}
          </div>
          {ready.length > 0 && (
            <div className="card pad">
              <div className="row between" style={{ marginBottom: 6 }}>
                <h2 style={{ fontSize: 19 }}>Approved, waiting for payout</h2>
                <span className="chip">{ready.length}</span>
              </div>
              <div className="note">Every approval is in. The payout is one more transaction; the program checks all the rules again before it pays the supplier.</div>
              {ready.map((inv) => (
                <div className="li" key={inv.pda}>
                  <div>
                    <b>{inv.description}</b> · {usd(inv.amount)}
                    <div className="note">{campaignName(inv.campaign)} · {PAYOUT_LABEL.ready} · {inv.approvals.length} approvals{inv.approvedBy?.length ? ` · signed by ${inv.approvedBy.map((a) => short(a.signer)).join(", ")}` : ""}</div>
                  </div>
                  <button className="btn sm" disabled={busy !== null} onClick={() => payout(inv.pda)}>{busy === inv.pda + "payout" ? "Paying…" : "Complete the payout"}</button>
                </div>
              ))}
            </div>
          )}
          <div className="card pad grid" style={{ gap: 10 }}>
            <div className="row between">
              <h2 style={{ fontSize: 19 }}>Signer changes and closing</h2>
              <span className="chip">{openProposals.length} open</span>
            </div>
            <div className="note">Replace a signer who left (or add a multisig such as a Squads vault in their place), or close a campaign so donors can take back what is left of their general gifts (unused zakat stays held; releasing it is not built yet). Each change needs {govC ? govC.threshold : 2} signers, on chain.</div>
            {openProposals.map((p) => {
              const c = state!.campaigns.find((x) => x.id === p.campaign)!;
              const mine = p.approvals.includes(seats.get(p.campaign)!);
              return (
                <div className="li" key={p.pda}>
                  <div>
                    <b>{p.kind === "close" ? "Close the campaign" : `Replace signer ${short(p.old)} with ${short(p.new)}`}</b>
                    <div className="note">{campaignName(p.campaign)} · {p.approvals.length}/{c.threshold} signers · {ago(p.time)}</div>
                  </div>
                  {mine ? <span className="chip ok">You agreed</span> : (
                    <button className="btn sm" disabled={busy !== null} onClick={() => run(p.pda, () => approveProposal(connection, wallet, c, p.pda), p.kind === "close" ? "Agreed. If that was the last signature, the campaign is closed and general gifts can be taken back." : "Agreed. If that was the last signature, the signer was replaced.")}>Agree (sign)</button>
                  )}
                </div>
              );
            })}
            {govC && (
              <div className="grid" style={{ gap: 8 }}>
                <div className="row wrap" style={{ gap: 8 }}>
                  <select className="input" style={{ maxWidth: 260 }} value={govC.id} onChange={(e) => setGov({ ...gov, campaign: Number(e.target.value) })}>
                    {myCampaigns.map((c) => <option key={c.id} value={c.id}>{campaignName(c.id)}</option>)}
                  </select>
                  <select className="input" style={{ maxWidth: 200 }} value={gov.old} onChange={(e) => setGov({ ...gov, old: e.target.value })}>
                    <option value="">Signer to replace…</option>
                    {govC.signers.map((s) => <option key={s} value={s}>{short(s)}{s === me ? " (you)" : ""}</option>)}
                  </select>
                  <input className="input" style={{ maxWidth: 260 }} placeholder="New signer address (wallet or multisig vault)" value={gov.next} onChange={(e) => setGov({ ...gov, next: e.target.value.trim() })} />
                </div>
                <div className="row wrap" style={{ gap: 8 }}>
                  <button className="btn sm" disabled={busy !== null || !gov.old || !gov.next} onClick={() => run("rot", () => propose(connection, wallet, govC, "rotate", gov.old, gov.next), "Proposal signed. It applies once enough signers agree.")}>Propose the replacement</button>
                  <button className="btn danger sm" disabled={busy !== null} onClick={() => run("close", () => propose(connection, wallet, govC, "close"), "Proposal to close signed. Once enough signers agree, pending invoices die and donors can take back their general gifts; unused zakat stays held.")}>Propose closing this campaign</button>
                </div>
              </div>
            )}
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
          <h3 style={{ fontSize: 18 }}>{seatNames.join(" · ") || "Signer"}</h3>
          <div className="row between"><span className="note">Key</span>{key && <AddrLink addr={key}>{short(key)}</AddrLink>}</div>
          <div className="row between"><span className="note">Approvals given</span><b>{history.length - vetoes}</b></div>
          <div className="row between"><span className="note">Vetoes</span><b>{vetoes}</b></div>
          <div className="note">Rules enforced by the program: 2 of 3 signatures to pay, all 3 when the AI Auditor holds an invoice or does not answer in time, and one veto ends it. On a campaign with a disaster fast path, one signer may pay a small invoice at once; the Auditor reviews it afterwards.</div>
          {msg && <div className={`verdict ${msg.ok ? "fair" : "hold"}`}>{msg.text} {msg.sig && <TxLink sig={msg.sig} />}</div>}
        </aside>
      </div>
    </>
  );
}
