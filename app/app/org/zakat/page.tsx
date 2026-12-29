"use client";
// The charity's zakat panel: collected, distributed, pending and held zakat by campaign and asnaf,
// one work list, eligibility reviews and disputes, and a CSV with the Solana references.
// Anyone can read the totals (no recipient identities); only the charity's wallet adds records.
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { campaignName } from "@/components/Bits";
import { short, usd } from "@/lib/chain";
import { useChain } from "@/lib/useChain";
import { archived } from "@/lib/catalog";
import { isPublicId } from "@/lib/publicTotals";
import { isTestCampaign } from "@/lib/ownCampaign";
import { useSession } from "@/lib/useSession";
import { ASNAF, zakatEligible } from "@/lib/zakat";
import { METHODS, campaignReport, workList, zakatCsv, type Dispute, type Method, type Review } from "@/lib/zakatReport";

type Book = { reviews: Review[]; disputes: Dispute[] };
const day = (s: number) => new Date(s * 1000).toLocaleDateString();

export default function ZakatPanel() {
  const { state } = useChain();
  const { roles } = useSession();
  const [book, setBook] = useState<Book>({ reviews: [], disputes: [] });
  const [mineOnly, setMineOnly] = useState(true);
  const load = () => fetch("/api/zakat-review", { cache: "no-store" }).then((r) => r.json()).then(setBook).catch(() => {});
  useEffect(() => { load(); }, []);
  const all = useMemo(() => (state?.campaigns ?? []).filter((c) => zakatEligible(c.category) && (c.zakatRaised > 0 || roles.charity.includes(c.id))), [state, roles]);
  const runs = all.filter((c) => roles.charity.includes(c.id));
  // signed out (or running none): old archive campaigns and throwaway test campaigns stay out of the public view
  const pub = all.filter((c) => !archived(c.id) && (isPublicId(c.id) || !isTestCampaign(c, state?.registry))); // the showcase samples use test roles too, and stay
  const shown = mineOnly && runs.length ? runs : runs.length ? all : pub;
  const hidden = runs.length ? 0 : all.length - pub.length;
  const invoices = state?.invoices ?? [];
  const reports = shown.map((c) => ({ c, r: campaignReport(c, invoices, book.reviews, book.disputes) }));
  const work = workList(shown, invoices, book.reviews, book.disputes);
  // in cents; null when any campaign's zakat ledger could not be read (never shown as 0)
  const sum = (k: "collected" | "distributed" | "pending" | "held") => reports.some((x) => x.r[k] === null) ? null : reports.reduce((s, x) => s + Math.round((x.r[k] ?? 0) * 100), 0) / 100;
  const money = (n: number | null) => (n === null ? "not known" : usd(n, 2));

  const csv = () => {
    const text = zakatCsv({ campaigns: state!.campaigns, invoices }, shown.map((c) => c.id), campaignName);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
    a.download = `whitedon-zakat-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  };

  return (
    <>
      <div className="section-title page-hero">
        <div>
          <h1 style={{ fontSize: 30 }}>Zakat books</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 760 }}>
            Zakat collected, paid out, waiting and held, by campaign and by the class of recipients (asnaf) each invoice was tagged with. The totals come from Solana.
            Eligibility reviews and disputes are records the charity writes; WhiteDon does not rule on religious eligibility. No recipient is named here.
          </p>
        </div>
      </div>

      {!state && <div className="card pad note">Loading…</div>}
      {state && (
        <>
          <div className="row wrap between" style={{ gap: 8, marginBottom: 12 }}>
            <div className="row wrap" style={{ gap: 8 }}>
              {runs.length > 0 && (
                <label className="row note" style={{ gap: 6 }}><input type="checkbox" checked={mineOnly} onChange={(e) => setMineOnly(e.target.checked)} /> Only the campaigns my wallet runs ({runs.length})</label>
              )}
              {!runs.length && <span className="note">Read only. Sign in with a charity&apos;s wallet on <Link className="x" href="/org">For charities</Link> to add reviews.{hidden ? ` Archive and test campaigns (${hidden}) are left out here.` : ""}</span>}
            </div>
            <div className="row" style={{ gap: 8 }}>
              <button className="btn ghost sm" onClick={csv} disabled={!shown.length}>Download CSV</button>
              <button className="btn ghost sm" onClick={() => window.print()}>Save as PDF</button>
            </div>
          </div>

          <div className="kpis" style={{ marginBottom: 16 }}>
            <div className="stat"><b>{money(sum("collected"))}</b><span>zakat collected</span></div>
            <div className="stat"><b>{money(sum("distributed"))}</b><span>paid to suppliers</span></div>
            <div className="stat"><b>{money(sum("pending"))}</b><span>on invoices waiting</span></div>
            <div className="stat"><b>{money(sum("held"))}</b><span>held for a human decision (closed campaigns)</span></div>
            <div className="stat"><b>{usd(0, 2)}</b><span>refunded (zakat is not refunded by formula)</span></div>
          </div>

          <div className="card pad" style={{ marginBottom: 16 }}>
            <div className="row between"><h2 style={{ fontSize: 19 }}>Work list</h2><span className="chip">{work.length}</span></div>
            {!work.length && <div className="note">Nothing waiting.</div>}
            {work.map((w, k) => (
              <div className="li" key={k}>
                <div><b>{w.what}</b> · {campaignName(w.campaign)}{w.invoice ? <> · <span className="mono note">{short(w.invoice)}</span></> : null}<div className="note">{w.detail}</div></div>
              </div>
            ))}
          </div>

          {reports.map(({ c, r }) => (
            <div className="card pad grid" key={c.id} style={{ gap: 10, marginBottom: 16 }}>
              <div className="row between wrap">
                <h2 style={{ fontSize: 19 }}>{campaignName(c.id)}</h2>
                <span className="note">collected {usd(r.collected, 2)} · paid {money(r.distributed)} · waiting {usd(r.pending, 2)} · left {money(r.left)}{r.held === null ? " · held: not known" : r.held ? ` · held ${usd(r.held, 2)}` : ""}{r.ledger === "unknown" ? " · zakat ledger could not be read" : ""}</span>
              </div>
              <div className="org-scroll">
              <table className="org-table">
                <thead><tr><th>Asnaf</th><th>Tagged invoices</th><th>Paid invoices</th><th>Confirmed by recipients</th><th>Short delivery</th><th>Open disputes</th></tr></thead>
                <tbody>
                  {!r.asnaf.length && <tr><td colSpan={6} className="note">No asnaf-tagged invoice yet.</td></tr>}
                  {r.asnaf.map((a) => (
                    <tr key={a.asnaf}><td><b>{a.name}</b> <span className="note">{ASNAF[a.asnaf - 1]?.en}</span></td><td>{usd(a.allocated, 2)}</td><td>{usd(a.paid, 2)}</td><td>{usd(a.delivered, 2)} <span className="note">({a.confirmedUnits}/{a.units})</span></td><td>{a.short ? usd(a.short, 2) : "–"}</td><td>{a.disputes || "–"}</td></tr>
                  ))}
                </tbody>
              </table>
              </div>
              {r.asnaf.length > 0 && <div className="note">Confirmed counts only the recipients who used a one-time code from a registered witness (shown as confirmed/units); a wallet&apos;s own “I received it” is not counted. Invoice values. A tagged invoice spends zakat first and, once the zakat runs out, the rest of it comes from the campaign&apos;s other gifts; the chain keeps the campaign&apos;s zakat total ({money(r.distributed)} paid from zakat), not the zakat part of each invoice.</div>}
              <div className="note">
                <b>Eligibility review:</b>{" "}
                {r.review ? <>by {r.review.reviewer} on {day(r.review.at)} · serves {r.review.asnaf.map((k) => ASNAF[k - 1]?.name).join(", ")} · {r.review.method} · policy: {r.review.policy}{r.review.expert ? <> · expert: {r.review.expert.name}{r.review.expert.role ? ` (${r.review.expert.role})` : ""}, {day(r.review.expert.at)}</> : null}</> : "none recorded."}{" "}
                {r.expertMissing && <span className="chip warn">no expert review recorded</span>}
                {r.review && <div>This is the charity&apos;s own statement, written by wallet {short(r.review.by)}; WhiteDon does not check it.</div>}
              </div>
              {book.disputes.filter((d) => d.campaign === c.id).map((d) => (
                <div className="note" key={d.id}>Dispute on {short(d.invoice)} · raised by the {d.raisedBy} · {d.reason} · {d.resolved ? `resolved ${day(d.resolved.at)}: ${d.resolved.note}` : "open"}</div>
              ))}
              {roles.charity.includes(c.id) && <StaffForms campaign={c.id} invoices={invoices.filter((i) => i.campaign === c.id).map((i) => i.pda)} open={book.disputes.filter((d) => d.campaign === c.id && !d.resolved)} done={load} />}
            </div>
          ))}
          {!reports.length && <div className="card pad note">No zakat campaign yet.</div>}
        </>
      )}
    </>
  );
}

function StaffForms({ campaign, invoices, open, done }: { campaign: number; invoices: string[]; open: Dispute[]; done: () => void }) {
  const [f, setF] = useState({ asnaf: [] as number[], method: METHODS[0] as Method, policy: "", reviewer: "", expertName: "", expertRole: "", note: "" });
  const [d, setD] = useState({ invoice: "", raisedBy: "recipient", reason: "" });
  const [msg, setMsg] = useState("");
  const post = async (b: object) => {
    const r = await fetch("/api/zakat-review", { method: "POST", body: JSON.stringify({ campaign, ...b }) });
    const j = await r.json();
    setMsg(r.ok ? "Saved." : j.error);
    if (r.ok) done();
    return r.ok;
  };
  return (
    <details className="grid" style={{ gap: 8 }}>
      <summary className="linkish">Add a review record or a dispute (staff)</summary>
      <div className="grid" style={{ gap: 6 }}>
        <b>Eligibility review</b>
        <div className="row wrap" style={{ gap: 8 }}>
          {ASNAF.map((a, i) => (
            <label key={a.key} className="row note" style={{ gap: 4 }}><input type="checkbox" checked={f.asnaf.includes(i + 1)} onChange={(e) => setF({ ...f, asnaf: e.target.checked ? [...f.asnaf, i + 1] : f.asnaf.filter((x) => x !== i + 1) })} />{a.name}</label>
          ))}
        </div>
        <select className="input" value={f.method} onChange={(e) => setF({ ...f, method: e.target.value as Method })}>{METHODS.map((m) => <option key={m}>{m}</option>)}</select>
        <input className="input" placeholder="Your zakat policy (name or link)" value={f.policy} onChange={(e) => setF({ ...f, policy: e.target.value })} />
        <input className="input" placeholder="Reviewing organization" value={f.reviewer} onChange={(e) => setF({ ...f, reviewer: e.target.value })} />
        <div className="row" style={{ gap: 8 }}>
          <input className="input" placeholder="Scholar or board consulted (optional)" value={f.expertName} onChange={(e) => setF({ ...f, expertName: e.target.value })} />
          <input className="input" placeholder="Their role (optional)" value={f.expertRole} onChange={(e) => setF({ ...f, expertRole: e.target.value })} />
        </div>
        <div className="note">Leave the scholar empty if none was consulted: the panel then shows the expert review as missing.</div>
        <button className="btn sm" onClick={() => post({ kind: "review", ...f })}>Save the review</button>
      </div>
      <div className="grid" style={{ gap: 6 }}>
        <b>Dispute</b>
        <select className="input" value={d.invoice} onChange={(e) => setD({ ...d, invoice: e.target.value })}><option value="">Invoice…</option>{invoices.map((p) => <option key={p} value={p}>{short(p)}</option>)}</select>
        <select className="input" value={d.raisedBy} onChange={(e) => setD({ ...d, raisedBy: e.target.value })}>{["recipient", "donor", "witness", "staff"].map((x) => <option key={x}>{x}</option>)}</select>
        <input className="input" placeholder="What is disputed (no names)" value={d.reason} onChange={(e) => setD({ ...d, reason: e.target.value })} />
        <button className="btn sm" onClick={async () => { if (await post({ kind: "dispute", ...d })) setD({ invoice: "", raisedBy: "recipient", reason: "" }); }}>Record the dispute</button>
        {open.map((x) => (
          <button key={x.id} className="btn ghost sm" onClick={() => { const note = prompt("How was it resolved?"); if (note) post({ kind: "resolve", id: x.id, note }); }}>Resolve the dispute on {short(x.invoice)}</button>
        ))}
      </div>
      {msg && <div className="note">{msg}</div>}
    </details>
  );
}
