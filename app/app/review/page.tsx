"use client";
import RoleGate from "@/components/RoleGate";
import { useCallback, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useSession } from "@/lib/useSession";
import { signReview } from "@/lib/signReview";
import Stamp, { type StampData } from "@/components/Stamp";
import { CAMPAIGNS, type CampaignMeta } from "@/lib/catalog";
import { ownRun, seatLabel } from "@/lib/ownCampaign";
import { attachFile, photoOwn } from "@/lib/ownInvoice";
import { programError } from "@/lib/errors";
import CharityInvoice from "@/components/CharityInvoice";
import { PayeeLabel } from "@/components/Rules";
import { SUPPLIERS, validVkn } from "@/lib/suppliers";
import { requiredApprovals, short, usd, type CampaignView, type InvoiceView } from "@/lib/chain";
import { useChain, refreshChain } from "@/lib/useChain";
import { StatusChip, TxLink, ago, campaignName } from "@/components/Bits";
import VerifyFile from "@/components/VerifyFile";
import { refreshEvidence, useEvidence } from "@/lib/useEvidence";
import { explorer } from "@/lib/chain";
import { sha256File } from "@/lib/memo";
import type { Evidence } from "@/lib/evidence";
import { useOrders, refreshOrders, type OrderView } from "@/lib/useOrders";
import Link from "next/link";
import PriceCompare from "@/components/PriceCompare";
import { unitOf } from "@/lib/orderTypes";
import { normItem } from "@/lib/priceRules";
import { Glyph } from "@/components/Glyph";

type Toast = { ok: boolean; text: string; sig?: string } | null;

export default function ReviewPage() {
  return (
    <RoleGate need="charity-or-signer" title="Invoice review">
      <Review />
    </RoleGate>
  );
}

function Review() {
  const [stamp, setStamp] = useState<StampData>(null);
  const clearStamp = useCallback(() => setStamp(null), []);
  const { state } = useChain();
  const [toast, setToast] = useState<Toast>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);
  const evidence = useEvidence();
  const orders = useOrders();

  const { roles } = useSession();
  const wallet = useWallet();
  const { connection } = useConnection();
  // Only the campaigns this wallet runs or signs for.
  const mine = (i: InvoiceView) => roles.charity.includes(i.campaign) || roles.signer.includes(i.campaign);
  const pending = state?.invoices.filter((i) => mine(i) && i.status === "pending" && !i.withdrawn) ?? [];
  const done = state?.invoices.filter((i) => mine(i) && (i.status !== "pending" || i.withdrawn)) ?? [];

  async function call(url: string, body: unknown, key: string) {
    setBusy(key);
    setToast(null);
    try {
      const r = await fetch(url, { method: "POST", body: body instanceof FormData ? body : JSON.stringify(body) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Request failed");
      await Promise.all([refreshChain(), refreshEvidence(), refreshOrders()]);
      return j;
    } catch (e) {
      setToast({ ok: false, text: (e as Error).message });
      return null;
    } finally {
      setBusy(null);
    }
  }

  /** Steps the charity signs in its own wallet. */
  async function own(key: string, f: () => Promise<{ text: string; sig?: string }>) {
    setBusy(key);
    setToast(null);
    try {
      const r = await f();
      await Promise.all([refreshChain(), refreshEvidence()]);
      setToast({ ok: true, ...r });
    } catch (e) {
      setToast({ ok: false, text: programError(e) });
      await refreshChain().catch(() => {});
    } finally {
      setBusy(null);
    }
  }

  async function runAuditor() {
    const j = await call("/api/auditor", {}, "auditor");
    if (j) setToast({ ok: true, text: j.reviewed ? `AI Auditor reviewed ${j.reviewed} invoice(s) (${j.mode} mode).` : "Nothing new to review." });
  }

  return (
    <>
      <div className="section-title page-hero">
        <div>
          <h1 style={{ fontSize: 30 }}>Nothing is paid until it passes here</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 680 }}>
            The AI Auditor prices each invoice against fair-market data and can put a hold on it. A held invoice needs every signer, not just {""}
            the usual 2 of 3. One veto stops it for good. Each signer approves or vetoes in their own wallet; you see the campaigns your signed-in wallet runs or signs for.
          </p>
        </div>
        <button className="btn" onClick={runAuditor} disabled={busy !== null}>
          {busy === "auditor" ? "Auditor is reading…" : "Run AI Auditor"}
        </button>
      </div>

      <div className="c-grid" style={{ marginTop: 0 }}>
        <div className="grid">
          {pending.length === 0 && state && <div className="card pad note">No invoices waiting. Submit one on the right to see the Auditor work.</div>}
          {!state && <div className="card pad note">Reading the chain…</div>}
          {pending.map((inv) => {
            const c = state!.campaigns.find((x) => x.id === inv.campaign)!;
            return <InvoiceCard key={inv.pda} inv={inv} c={c} busy={busy} order={orders?.find((o) => o.invoice === inv.pda)} evidence={(evidence ?? []).filter((e) => e.invoice === inv.pda)} onPhoto={async (f) => {
              const fd = new FormData();
              fd.append("invoice", inv.pda);
              fd.append("file", f);
              fd.append("sha256", await sha256File(f));
              fd.append("takenAt", String(f.lastModified));
              if (ownRun(c)) return own(inv.pda + "photo", async () => ({ text: "Delivery photo fingerprinted and signed on Solana in your wallet.", sig: (await photoOwn(connection, wallet, c.authority, fd)).evidence.anchorTx }));
              const j = await call("/api/evidence", fd, inv.pda + "photo");
              if (j) setToast({ ok: true, text: "Delivery photo fingerprinted and signed on Solana by the charity.", sig: j.evidence.anchorTx });
            }} onFile={(f) => own(inv.pda + "file", async () => {
              const { note } = await attachFile(inv.pda, f);
              return { text: note ? `File matched. AI Auditor: ${note.verdict} (risk ${note.score}/100)` : "File matched and recorded. Run the AI Auditor to have it reviewed.", sig: note?.tx };
            })} me={wallet.publicKey?.toBase58() ?? ""} onSign={async (action) => {
              setBusy(inv.pda + action);
              setToast(null);
              try {
                const j = await signReview(connection, wallet, inv.pda, action);
                setStamp({ kind: action === "veto" ? "veto" : j.paid ? "paid" : "approved", amount: usd(inv.amount), line: inv.description, sig: j.sig });
                await refreshChain();
              } catch (e) {
                setToast({ ok: false, text: (e as Error).message });
              } finally {
                setBusy(null);
              }
            }} />;
          })}

          <button className="btn ghost" onClick={() => setShowDone(!showDone)} style={{ justifySelf: "start" }}>
            {showDone ? "Hide" : "Show"} decided invoices ({done.length})
          </button>
          {showDone && (
            <div className="card pad">
              {done.map((inv) => (
                <div className="li" key={inv.pda}>
                  <div>
                    <b>{inv.description}</b>
                    <div className="note">{campaignName(inv.campaign)} · {usd(inv.amount)} · AI risk {inv.aiScore}/100 · {ago(inv.time)}</div>
                  </div>
                  <StatusChip inv={inv} />
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="grid" style={{ gap: 16, alignContent: "start" }}>
          <PostInvoice busy={busy} own={own} onSubmit={async (b) => {
            const j = await call("/api/invoice", b, "submit");
            if (j) setToast({ ok: !j.note?.hold, text: j.note ? `Submitted. AI Auditor: ${j.note.verdict} (risk ${j.note.score}/100)` : "Submitted.", sig: j.note?.tx ?? j.sig });
          }} />
          <VerifyFile compact />
        </div>
      </div>

      <Stamp data={stamp} onDone={clearStamp} />
      {toast && (
        <div className="card toast" role="status">
          {toast.text} {toast.sig && <TxLink sig={toast.sig} />}
          <button className="btn ghost sm" style={{ marginLeft: 8 }} onClick={() => setToast(null)}>Close</button>
        </div>
      )}
    </>
  );
}

function EvidenceList({ evidence, inv, c, me, busy, onPhoto, onFile }: { evidence: Evidence[]; inv: InvoiceView; c: CampaignView; me: string; busy: string | null; onPhoto: (f: File) => void; onFile: (f: File) => void }) {
  const own = ownRun(c), hasFile = evidence.some((e) => e.kind === "invoice");
  return (
    <div className="row wrap note" style={{ gap: 10 }}>
      {evidence.map((e) => (
        <span key={e.id} className="chip" title={e.sha256}>
          <Glyph name={e.kind === "invoice" ? "receipt" : "camera"} size={13} /> {e.kind === "invoice" ? "invoice file" : "delivery photo"} {e.withdrawn ? "(withdrawn)" : ""}
          {e.anchorTx && <> · <a className="x" href={explorer("tx", e.anchorTx)} target="_blank" rel="noreferrer">on Solana ↗</a></>}
        </span>
      ))}
      {!hasFile && <span>{own ? "The invoice file has not been handed in, only its fingerprint." : "No invoice file attached (demo text invoice)."}</span>}
      {!hasFile && own && me === c.authority && inv.uri === "sha256:" + inv.hash && (
        <label className="btn ghost sm" style={{ cursor: busy ? "wait" : "pointer" }}>
          {busy === inv.pda + "file" ? "Checking…" : "＋ Attach the invoice file"}
          <input type="file" accept="application/pdf,image/*" style={{ display: "none" }} disabled={busy !== null} onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ""; }} />
        </label>
      )}
      {(!own || me === c.authority) && <label className="btn ghost sm" style={{ cursor: busy ? "wait" : "pointer" }}>
        {busy === inv.pda + "photo" ? "Signing…" : "＋ Delivery photo"}
        <input type="file" accept="image/*" style={{ display: "none" }} disabled={busy !== null} onChange={(e) => { const f = e.target.files?.[0]; if (f) onPhoto(f); e.target.value = ""; }} />
      </label>}
    </div>
  );
}

function InvoiceCard({ inv, c, busy, onSign, evidence, onPhoto, onFile, order, me }: {
  onFile: (f: File) => void;
  me: string;
  inv: InvoiceView; c: CampaignView; busy: string | null; order?: OrderView;
  onSign: (action: "approve" | "veto") => void;
  evidence: Evidence[]; onPhoto: (f: File) => void;
}) {
  const reg = useChain().state?.registry;
  const need = requiredApprovals(c, inv);
  const n = inv.note;
  const m = inv.description.match(/^\s*([\d,.]+)\s*[×x]\s*(.+?)\s*@\s*\$?([\d,.]+)/i);
  const line = m ? { item: m[2], unit: Number(m[3].replace(/,/g, "")) } : null;
  const cls = !inv.audited ? "wait" : inv.aiHeld ? "hold" : "fair";
  return (
    <div className="card inv">
      <div className="row between wrap">
        <div>
          <div className="note">{campaignName(inv.campaign)} · invoice #{inv.index + 1} · {ago(inv.time)}</div>
          <h3 style={{ fontSize: 18, marginTop: 4 }}>{inv.description}</h3>
          <div className="note">Total <b style={{ color: "var(--text)" }}>{usd(inv.amount, 2)}</b> to <PayeeLabel payee={inv.payee} reg={reg} /> · file hash <span className="mono">{inv.hash.slice(0, 10)}…</span></div>
        </div>
        <StatusChip inv={inv} required={need} />
      </div>
      {order ? (
        <div className="note order-line">
          <Glyph name="receipt" size={13} /> Matched to purchase order <Link className="x mono" href={`/supplier/${order.id}`}>{order.id}</Link> ({order.line.qty} × {order.line.item} @ {usd(order.line.unitPrice, 2)}, placed {order.date})
          {order.confirm ? " · supplier confirmed ✓" : " · supplier has not confirmed"}
          {" · pays "}<b>{order.supplierName}</b> directly
          {!evidence.some((e) => e.kind === "delivery" && !e.withdrawn) && <b style={{ color: "var(--warn)" }}> · add the delivery photo before approving</b>}
        </div>
      ) : !ownRun(c) && <div className="note">No purchase order linked.</div>}
      <EvidenceList evidence={evidence} inv={inv} c={c} me={me} busy={busy} onPhoto={onPhoto} onFile={onFile} />
      {line && (
        <PriceCompare item={line.item} unit={order?.line.unit ?? unitOf(normItem(line.item))} unitPrice={line.unit} campaign={inv.campaign}
          quotes={order?.quotes} quoteReason={order?.quoteReason} quotesTx={order?.quotesTx} chosen={order?.supplier} />
      )}

      <div className={`verdict ${cls}`}>
        {!inv.audited ? (
          <>The AI Auditor has not reviewed this invoice yet. It cannot be paid until it does.</>
        ) : (
          <>
            <div className="row between">
              <b>{inv.aiHeld ? "Held by AI Auditor" : "AI Auditor: looks fair"}</b>
              <span className="score" style={{ color: inv.aiHeld ? "var(--bad)" : "var(--ok)" }}>{inv.aiScore}<span className="note">/100 risk</span></span>
            </div>
            {n && <div style={{ marginTop: 6 }}>{n.verdict}</div>}
            {n && n.reasons.length > 0 && <ul>{n.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>}
            <div className="note" style={{ marginTop: 6 }}>
              {inv.aiHeld ? `Needs all ${need} signers to approve.` : `Needs ${need} of ${c.signers.length} signers${c.rules ? ", and the independent signer must be one of them" : ""}.`}{c.rules && !c.rules.accepted && <b> The independent signer has not accepted the seat yet, so nothing can be paid.</b>}
              {n && <> · {n.reader === "ai" ? "AI read the file + rules" : n.mode === "claude" ? "Claude + rules" : n.mode === "gemini" ? "Gemini + rules" : "Rules"} · {n.tx && <TxLink sig={n.tx} label="verdict tx" />}</>}
              {n?.readerSummary && <div style={{ marginTop: 4 }}><b>AI reading:</b> {n.readerSummary}</div>}
            </div>
          </>
        )}
      </div>

      <div className="signers">
        {c.signers.map((s, i) => {
          const ok = inv.approvals.includes(i);
          return (
            <div className={`signer ${ok ? "done" : ""}`} key={s}>
              <div><b>{seatLabel(c, i)}</b><div className="mono note">{short(s)}</div></div>
              {ok ? (
                <span className="chip ok" style={{ justifySelf: "start" }}>Approved</span>
              ) : s === me ? (
                <div className="row">
                  <button className="btn ok sm" disabled={busy !== null} onClick={() => onSign("approve")}>Approve</button>
                  <button className="btn danger sm" disabled={busy !== null} onClick={() => onSign("veto")}>Veto</button>
                </div>
              ) : (
                <span className="note">Waiting for this signer&apos;s wallet</span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** The samples post with the server's test key; a campaign run from the charity's own wallet posts with that wallet. */
function PostInvoice({ busy, onSubmit, own }: { busy: string | null; onSubmit: (b: object) => void; own: (key: string, f: () => Promise<{ text: string; sig?: string }>) => void }) {
  const { roles } = useSession();
  const { state } = useChain();
  if (!roles.charity.length) return <div className="card pad note">Invoices are posted by the charity that runs the campaign. Your wallet signs; it does not post invoices.</div>;
  if (!state) return <div className="card pad note">Reading the chain…</div>;
  const mine = state.campaigns.filter((c) => roles.charity.includes(c.id));
  const wallets = mine.filter(ownRun);
  const samples = CAMPAIGNS.filter((m) => mine.some((c) => c.id === m.id && !ownRun(c)));
  return (
    <>
      {wallets.length > 0 && <CharityInvoice campaigns={wallets} busy={busy} own={own} />}
      {samples.length > 0 && <SubmitInvoice runs={samples} busy={busy} onSubmit={onSubmit} />}
    </>
  );
}

function SubmitInvoice({ busy, onSubmit, runs }: { busy: string | null; onSubmit: (b: object) => void; runs: CampaignMeta[] }) {
  const orders = useOrders();
  const [order, setOrder] = useState("");
  const [campaign, setCampaign] = useState(() => runs[0]?.id ?? 1);
  const [supplier, setSupplier] = useState(0);
  const [invoiceNo, setInvoiceNo] = useState("");
  const [vkn, setVkn] = useState(SUPPLIERS[0].vkn);
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [ettn, setEttn] = useState("");
  const [qty, setQty] = useState(60);
  const [item, setItem] = useState("Hygiene kit");
  const [unit, setUnit] = useState(38);
  const [file, setFile] = useState<File | null>(null);
  const [sha, setSha] = useState("");
  async function submit() {
    const fields = { campaign, qty, item, unit, supplier, invoiceNo, vkn, date, ettn, order };
    if (!file) return onSubmit(fields);
    const fd = new FormData();
    Object.entries(fields).forEach(([k, v]) => fd.append(k, String(v)));
    fd.append("file", file);
    fd.append("sha256", sha);
    onSubmit(fd);
  }
  return (
    <aside className="card pad grid" style={{ gap: 12, position: "sticky", top: 90 }}>
      <h3 style={{ fontSize: 18 }}>Submit a supplier invoice</h3>
      <div className="note">Acting as the campaign organiser. The AI Auditor reviews it the moment it lands on chain.</div>
      <label className="grid" style={{ gap: 6 }}>
        <span className="note">Campaign</span>
        <select className="input" value={campaign} onChange={(e) => { setCampaign(Number(e.target.value)); setOrder(""); }}>
          {runs.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
        </select>
      </label>
      <label className="grid" style={{ gap: 6 }}><span className="note">Purchase order</span>
        <select className="input" value={order} onChange={(e) => {
          const o = orders?.find((x) => x.id === e.target.value);
          setOrder(e.target.value);
          if (o) { setSupplier(o.supplier); setVkn(o.vkn); setQty(o.line.qty); setItem(o.line.item); setUnit(o.line.unitPrice); }
        }}>
          <option value="">No order (the auditor flags it)</option>
          {(orders ?? []).filter((o) => o.campaign === campaign && !o.invoice && o.status !== "cancelled").map((o) => (
            <option key={o.id} value={o.id}>{o.id} · {o.line.qty} × {o.line.item} · {o.supplierName.split(" ")[0]}{o.confirm ? "" : " (unconfirmed)"}</option>
          ))}
        </select>
        <Link className="note x" href="/orders">Place an order first →</Link></label>
      <div className="row">
        <label className="grid" style={{ gap: 6, flex: 1 }}><span className="note">Qty</span>
          <input className="input" type="number" value={qty} min={1} onChange={(e) => setQty(Number(e.target.value))} /></label>
        <label className="grid" style={{ gap: 6, flex: 1 }}><span className="note">Unit price ($)</span>
          <input className="input" type="number" value={unit} min={0.01} step={0.01} onChange={(e) => setUnit(Number(e.target.value))} /></label>
      </div>
      <label className="grid" style={{ gap: 6 }}><span className="note">Supplier (paid directly)</span>
        <select className="input" value={supplier} disabled={!!order} title={order ? "The supplier on the order is paid" : undefined} onChange={(e) => { const i = Number(e.target.value); setSupplier(i); setVkn(SUPPLIERS[i].vkn); }}>
          {SUPPLIERS.map((s, i) => <option key={s.key} value={i}>{s.name}</option>)}
        </select></label>
      <div className="row">
        <label className="grid" style={{ gap: 6, flex: 1 }}><span className="note">Invoice no.</span>
          <input className="input" value={invoiceNo} placeholder="e.g. KSL2026000123" onChange={(e) => setInvoiceNo(e.target.value)} /></label>
        <label className="grid" style={{ gap: 6, flex: 1 }}><span className="note">Date</span>
          <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
      </div>
      <label className="grid" style={{ gap: 6 }}><span className="note">Supplier tax no. (VKN) {vkn && !validVkn(vkn) && <span style={{ color: "var(--bad)" }}>· check digit wrong</span>}</span>
        <input className="input mono" value={vkn} onChange={(e) => setVkn(e.target.value.replace(/\D/g, "").slice(0, 11))} /></label>
      <label className="grid" style={{ gap: 6 }}><span className="note">e-Fatura / e-Arşiv ETTN (optional)</span>
        <input className="input mono" value={ettn} placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" onChange={(e) => setEttn(e.target.value.trim())} /></label>
      <label className="grid" style={{ gap: 6 }}><span className="note">Item</span>
        <input className="input" value={item} onChange={(e) => setItem(e.target.value)} /></label>
      <div className="row between"><span className="note">Total</span><b>{usd(qty * unit, 2)}</b></div>
      <label className="grid" style={{ gap: 6 }}><span className="note">Invoice file (PDF or photo, optional)</span>
        <input className="input" type="file" accept="application/pdf,image/*" onChange={async (e) => {
          const f = e.target.files?.[0] ?? null;
          setFile(f);
          setSha(f ? await sha256File(f) : "");
        }} /></label>
      {sha && <div className="note mono" style={{ fontSize: 11, wordBreak: "break-all" }}>sha256 {sha}<br />This fingerprint becomes the invoice account&apos;s hash on Solana.</div>}
      <button className="btn" disabled={busy !== null} onClick={submit}>
        {busy === "submit" ? "Submitting and auditing…" : "Submit invoice"}
      </button>
      <div className="note">Try a fair price (hygiene kit $18) and an inflated one ($38) to see the hold.</div>
    </aside>
  );
}
