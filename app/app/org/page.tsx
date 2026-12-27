"use client";
// Charity panel: one organization's campaigns, vaults, invoices (with the AI Auditor's flags),
// zakat and gifts, evidence, verification status and a CSV export. On devnet the campaign
// authority key is held by the server, so anyone can play the charity; a real charity applies
// for verification with its own wallet.
import RoleGate from "@/components/RoleGate";
import CampaignRules from "@/components/CampaignRules";
import OrgApply from "@/components/OrgApply";
import { useSession } from "@/lib/useSession";
import { LastMileCreate } from "@/components/LastMile";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { QUIET_NAME, useQuiet } from "@/lib/quiet";
import { CAMPAIGNS, metaById } from "@/lib/catalog";
import { explorer, fundOf, short, usd, type InvoiceView } from "@/lib/chain";
import { useChain, refreshChain } from "@/lib/useChain";
import { useEvidence, refreshEvidence } from "@/lib/useEvidence";
import { useOrgs, orgPost } from "@/lib/useOrgs";
import { sendMemo } from "@/lib/walletMemo";
import { ownRun } from "@/lib/ownCampaign";
import { withdrawOwn } from "@/lib/ownInvoice";
import { OrgBadge } from "@/components/OrgBadge";
import type { OrgRecord } from "@/lib/orgTypes";
import { StatusChip, ago } from "@/components/Bits";
import { Glyph } from "@/components/Glyph";

function csv(rows: (string | number)[][]) {
  return rows.map((r) => r.map((v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v))).join(",")).join("\n");
}
function download(name: string, text: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export default function OrgPanelPage() {
  return (
    <RoleGate need="charity" title="Charity panel" more={<OrgApply />}>
      <OrgPanel />
    </RoleGate>
  );
}

function OrgPanel() {
  const { state } = useChain();
  const quiet = useQuiet();
  const { connection } = useConnection();
  const wallet = useWallet();
  const orgs = useOrgs();
  const evidence = useEvidence();
  const { roles } = useSession();
  // the wallet's own verified organization first, also before its first campaign
  const known = [...new Set([...roles.orgs, ...(orgs?.known ?? CAMPAIGNS.map((c) => c.org))])];
  const [name, setName] = useState("");
  const org = name || known[0] || "";
  const rec = orgs?.orgs[org];
  const [msg, setMsg] = useState<{ ok: boolean; text: string; sig?: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const metas = CAMPAIGNS.filter((m) => m.org === org);
  const ids = new Set(metas.map((m) => m.id));
  const camps = (state?.campaigns ?? []).filter((c) => ids.has(c.id));
  const invs = (state?.invoices ?? []).filter((i) => ids.has(i.campaign));
  const dons = (state?.donations ?? []).filter((d) => ids.has(d.campaign));
  const k = useMemo(() => {
    const raised = camps.reduce((s, c) => s + c.raised, 0);
    const spent = camps.reduce((s, c) => s + c.spent, 0);
    const zakat = dons.filter((d) => d.kind === "zakat").reduce((s, d) => s + d.amount, 0);
    return { raised, spent, vault: camps.reduce((t, c) => t + fundOf(c).vault, 0), zakat, held: invs.filter((i) => i.aiHeld && i.status === "pending" && !i.withdrawn).length };
  }, [camps, dons, invs]);

  async function run(key: string, f: () => Promise<string | void>) {
    setBusy(key);
    setMsg(null);
    try {
      const text = await f();
      if (text) setMsg({ ok: true, text });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  async function withdraw(inv: InvoiceView) {
    const reason = prompt("Why is this invoice withdrawn? (e.g. wrong file, order cancelled)");
    if (!reason) return;
    await run(inv.pda, async () => {
      const c = state?.campaigns.find((x) => x.id === inv.campaign);
      let j;
      if (c && ownRun(c)) j = await withdrawOwn(connection, wallet, c.authority, inv.pda, reason);
      else {
        const r = await fetch("/api/withdraw", { method: "POST", body: JSON.stringify({ invoice: inv.pda, reason }) });
        j = await r.json();
        if (!r.ok) throw new Error(j.error);
      }
      await Promise.all([refreshChain(), refreshEvidence()]);
      setMsg({ ok: true, text: "Withdrawn. The reason is signed on Solana and the signers can no longer approve it.", sig: j.withdrawn.tx });
    });
  }

  function exportCsv() {
    const rows: (string | number)[][] = [["type", "campaign", "date", "description", "amount_usd", "status", "ai_risk", "held", "approvals", "counterparty", "account"]];
    // quiet gifts: the giver asked not to be shown, so the export leaves out the wallet, the amount and the account
    for (const d of dons) rows.push(quiet.has(d.pda) ? ["donation", metaById(d.campaign)?.title ?? d.campaign, new Date(d.time * 1000).toISOString(), d.kind, "not shown (given quietly)", "received", "", "", "", QUIET_NAME, ""] : ["donation", metaById(d.campaign)?.title ?? d.campaign, new Date(d.time * 1000).toISOString(), d.kind, d.amount, "received", "", "", "", d.donor, d.pda]);
    for (const i of invs)
      rows.push(["invoice", metaById(i.campaign)?.title ?? i.campaign, new Date(i.time * 1000).toISOString(), i.description, i.amount, i.withdrawn ? "withdrawn" : i.status, i.aiScore, i.aiHeld ? "yes" : "no", i.approvals.length, i.payee, i.pda]);
    download(`whitedon-${org.replace(/\W+/g, "-").toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`, csv(rows));
  }

  return (
    <>
      <div className="section-title page-hero">
        <div>
          <h1 style={{ fontSize: 30 }}>Charity panel</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 720 }}>
            Your campaigns, vaults, invoices and what the AI Auditor flagged, in one place, with a CSV export for your accountant. The sample organizations run on a test key held by the server; a verified organization runs its campaigns from its own wallet.
          </p>
          <div style={{ marginTop: 6 }}><OrgBadge name={org} light /></div>
        </div>
        <div className="grid" style={{ gap: 8, justifyItems: "end" }}>
          <select className="input" style={{ minWidth: 250, color: "#2a1a12", background: "#fffaf3" }} value={org} onChange={(e) => setName(e.target.value)} aria-label="Organization">
            {known.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          <button className="btn white" onClick={exportCsv} disabled={!state}>Export CSV</button>
        </div>
      </div>

      {msg && (
        <div className={`verdict ${msg.ok ? "fair" : "hold"}`} style={{ marginBottom: 16 }}>
          {msg.text} {msg.sig && <a className="x" href={explorer("tx", msg.sig)} target="_blank" rel="noreferrer">View tx ↗</a>}
        </div>
      )}

      <div className="kpis" style={{ marginBottom: 18 }}>
        <div><span className="note">Raised</span><b>{usd(k.raised)}</b></div>
        <div><span className="note">In vaults</span><b>{usd(k.vault)}</b></div>
        <div><span className="note">Paid to suppliers</span><b>{usd(k.spent)}</b></div>
        <div><span className="note">Zakat received</span><b>{usd(k.zakat)}</b></div>
        <div><span className="note">Held by the Auditor</span><b style={{ color: k.held ? "var(--bad)" : undefined }}>{k.held}</b></div>
      </div>

      <div className="c-grid" style={{ marginTop: 0 }}>
        <div className="grid" style={{ gap: 16 }}>
          <div className="card pad grid" style={{ gap: 8 }}>
            <div className="row between wrap"><h2 style={{ fontSize: 19 }}>Campaigns</h2>{roles.orgs.includes(org) && <Link className="x note" href="/start">Open a campaign →</Link>}</div>
            {!metas.length && <div className="note">No campaigns yet.</div>}
            <div className="org-scroll">
              <table className="org-table">
                <thead><tr><th>Campaign</th><th>Raised</th><th>Paid out</th><th>Gifts</th><th>Vault</th></tr></thead>
                <tbody>
                  {metas.map((m) => {
                    const c = camps.find((x) => x.id === m.id);
                    return (
                      <tr key={m.id}>
                        <td><Link className="x" href={`/campaign/${m.slug}`}>{m.title}</Link></td>
                        <td>{usd(c?.raised ?? 0)}</td>
                        <td>{usd(c?.spent ?? 0)}</td>
                        <td>{c?.donationCount ?? 0}</td>
                        <td>{c && <a className="x mono" href={explorer("address", c.vault)} target="_blank" rel="noreferrer">{short(c.vault)}</a>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <CampaignRules campaigns={state?.campaigns ?? []} />

          <LastMileCreate />

          <div className="card pad grid" style={{ gap: 8 }}>
            <div className="row between wrap"><h2 style={{ fontSize: 19 }}>Invoices</h2><Link className="x note" href="/review">Submit an invoice →</Link></div>
            {!invs.length && <div className="note">No invoices yet.</div>}
            <div className="org-scroll">
              <table className="org-table">
                <thead><tr><th>Invoice</th><th>Amount</th><th>Auditor</th><th>Files</th><th>Status</th><th></th></tr></thead>
                <tbody>
                  {invs.slice(0, 40).map((i) => {
                    const ev = (evidence ?? []).filter((e) => e.invoice === i.pda);
                    const canWithdraw = roles.charity.includes(i.campaign) && i.status === "pending" && !i.approvals.length && !i.withdrawn;
                    return (
                      <tr key={i.pda}>
                        <td>{i.description}<div className="note">{metaById(i.campaign)?.title} · {ago(i.time)}</div>{i.withdrawn && <div className="note">Withdrawn: “{i.withdrawn.reason}” · <a className="x" href={explorer("tx", i.withdrawn.tx)} target="_blank" rel="noreferrer">signed ↗</a></div>}</td>
                        <td>{usd(i.amount, 2)}</td>
                        <td>{i.audited ? <span style={{ color: i.aiHeld ? "var(--bad)" : "var(--ok)" }}>{i.aiScore}/100{i.aiHeld ? " held" : ""}</span> : "–"}</td>
                        <td>{ev.length ? <span className="row" style={{ gap: 4 }}>{ev.map((e, i) => <Glyph key={i} name={e.kind === "invoice" ? "receipt" : "camera"} size={15} label={e.kind === "invoice" ? "invoice file" : "delivery photo"} />)}</span> : "–"}</td>
                        <td><StatusChip inv={i} /></td>
                        <td>{canWithdraw && <button className="btn ghost sm" disabled={busy !== null} onClick={() => withdraw(i)}>{busy === i.pda ? "Signing…" : "Withdraw"}</button>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="note">Submitted the wrong file? Withdraw it before any signer acts. The invoice stays visible as withdrawn, with your signed reason.</div>
          </div>
        </div>

        <aside className="grid" style={{ gap: 16, alignContent: "start" }}>
          <Verification org={org} rec={rec} busy={busy} run={run} />
          <div className="card pad grid" style={{ gap: 6 }}>
            <h3 style={{ fontSize: 16 }}>Recent gifts</h3>
            {!dons.length && <div className="note">No gifts yet.</div>}
            {dons.slice(0, 8).map((d) => (
              <div className="li" key={d.pda}>
                {quiet.has(d.pda) ? <span className="note">{d.kind} · {QUIET_NAME}, amount not shown</span> : <span>{usd(d.amount, 2)} <span className="note">{d.kind}</span></span>}
                <Link className="x note" href={"/track/" + d.pda}>{ago(d.time)} →</Link>
              </div>
            ))}
          </div>
        </aside>
      </div>
    </>
  );
}

function Verification({ org, rec, busy, run }: {
  org: string;
  rec: OrgRecord | undefined;
  busy: string | null;
  run: (key: string, f: () => Promise<string | void>) => Promise<void>;
}) {
  const { connection } = useConnection();
  const wallet = useWallet();
  const { setVisible } = useWalletModal();
  const [licenseNo, setLicense] = useState("");
  const [authority, setAuthority] = useState("");
  const [newName, setNewName] = useState("");
  if (rec?.status === "sample")
    return (
      <div className="card pad grid" style={{ gap: 6 }}>
        <h3 style={{ fontSize: 16 }}>Verification</h3>
        <span className="chip warn" style={{ justifySelf: "start" }}>Sample organization (fictional)</span>
        <div className="note">Made up for this demo and played by WhiteDon&apos;s own test key. It has no licence, and it is not verified. It can take test gifts only.</div>
      </div>
    );
  if (rec?.status === "verified")
    return (
      <div className="card pad grid" style={{ gap: 6 }}>
        <h3 style={{ fontSize: 16 }}>Verification</h3>
        <span className="chip ok" style={{ justifySelf: "start" }}>✓ Verified</span>
        <div className="note">Licence {rec.licenseNo} · {rec.authority}</div>
        <div className="note">
          <a className="x" href={explorer("tx", rec.applyTx)} target="_blank" rel="noreferrer">signed application</a>
          {rec.verifyTx && <> · <a className="x" href={explorer("tx", rec.verifyTx)} target="_blank" rel="noreferrer">desk approval</a></>}
        </div>
      </div>
    );
  const name = newName.trim() || org;
  const body = { name, licenseNo: licenseNo.trim(), authority: authority.trim() };
  return (
    <div className="card pad grid" style={{ gap: 8 }}>
      <h3 style={{ fontSize: 16 }}>Verification</h3>
      {rec?.status === "pending" ? (
        <>
          <span className="chip warn" style={{ justifySelf: "start" }}><Glyph name="hourglass" size={13} /> Waiting for the desk</span>
          <div className="note">Licence {rec.licenseNo} · <a className="x" href={explorer("tx", rec.applyTx)} target="_blank" rel="noreferrer">signed application</a>. <Link className="x" href="/org/desk">Open the verification desk →</Link> · <Link className="x" href="/org/zakat">Zakat books →</Link></div>
        </>
      ) : (
        <>
          <div className="note">Donations open after approval. A real organization signs its application (licence number and issuing authority) in its own wallet, and the desk checks it. Please do not enter another organization's details.</div>
          <input className="input" placeholder={`Organization (default: ${org})`} value={newName} onChange={(e) => setNewName(e.target.value)} />
          <input className="input" placeholder="Licence / registration no." value={licenseNo} onChange={(e) => setLicense(e.target.value)} />
          <input className="input" placeholder="Issuing authority" value={authority} onChange={(e) => setAuthority(e.target.value)} />
          {wallet.publicKey ? (
            <button className="btn" disabled={busy !== null} onClick={() => run("apply", async () => {
              const w = wallet.publicKey!.toBase58();
              const { memo } = await orgPost<{ memo: string }>({ action: "apply-memo", wallet: w, ...body });
              const sig = await sendMemo(connection, wallet, memo);
              await orgPost({ action: "apply", wallet: w, sig, ...body });
              return "Application signed in your wallet and sent to the verification desk.";
            })}>{busy === "apply" ? "Waiting for your wallet…" : "Sign application with my wallet"}</button>
          ) : (
            <button className="btn" onClick={() => setVisible(true)}>Connect wallet to apply</button>
          )}
          {!newName.trim() && (
            <button className="btn ghost sm" disabled={busy !== null} onClick={() => run("apply-demo", async () => {
              await orgPost({ action: "apply-demo", ...body });
              return "Marked as a sample organization (fictional).";
            })}>Or mark it as a sample organization</button>
          )}
        </>
      )}
    </div>
  );
}
