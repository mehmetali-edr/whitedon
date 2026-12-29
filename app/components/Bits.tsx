"use client";
import Link from "next/link";
import { CATEGORIES, type CampaignMeta } from "@/lib/catalog";
import { explorer, usd, type CampaignView, type InvoiceView } from "@/lib/chain";
import { ELIGIBILITY_NOTE, SADAQAH_WHY, asnafLabel, asnafLong, asnafOf } from "@/lib/zakat";
import { CatGlyph } from "./Glyph";
import { zakatLabel } from "@/lib/zakatLabel";
import { useZakatReviews } from "@/lib/useZakatReviews";

export function Progress({ c }: { c: Pick<CampaignView, "raised" | "goal" | "spent"> }) {
  const pct = Math.min(100, (c.raised / c.goal) * 100);
  const spentPct = Math.min(100, (c.spent / c.goal) * 100);
  return (
    <div className="grid" style={{ gap: 8 }}>
      <div className="bar">
        <i style={{ width: pct + "%" }} />
        <i className="spent" style={{ width: spentPct + "%" }} />
      </div>
      <div className="row between note">
        <span>
          <b style={{ color: "var(--text)" }}>{usd(c.raised)}</b> of {usd(c.goal)}
        </span>
        <span>{usd(c.spent)} paid out</span>
      </div>
    </div>
  );
}

/** "Zakat · Fuqara, Masakin" or "Sadaqah": follows the on-chain zakat rule. */
export function FundTag({ meta, inline }: { meta: CampaignMeta; inline?: boolean }) {
  const a = asnafOf(meta);
  const reviews = useZakatReviews();
  return (
    <span className={`fund-tag ${a.length ? "zakat" : "sadaqah"}${inline ? " inline" : ""}`} title={a.length ? `${zakatLabel(meta.id, reviews)}. Asnaf: ${asnafLong(a)}. ${ELIGIBILITY_NOTE}` : `Sadaqah only. ${SADAQAH_WHY[meta.category] ?? ""}`}>
      {a.length ? <>{zakatLabel(meta.id, reviews, true)} · {asnafLabel(a)}</> : "Sadaqah"}
    </span>
  );
}

export function CampaignCard({ meta, c, goalOnlyWhenMissing }: { meta: CampaignMeta; c?: CampaignView; goalOnlyWhenMissing?: boolean }) {
  const view = c ?? { raised: 0, goal: meta.goalUsd, spent: 0 };
  return (
    <Link href={`/campaign/${meta.slug}`} className="card ccard">
      <div className="ph">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={meta.photo} alt="" loading="lazy" />
        <div className="chips">
          {meta.urgent && <span className="chip urgent">Urgent</span>}
          <span className="chip"><CatGlyph k={CATEGORIES[meta.category].key} /> {CATEGORIES[meta.category].label}</span>
        </div>
      </div>
      <div className="body">
        <h3>{meta.title}</h3>
        <div className="note">{meta.location} · {meta.org}</div>
        <FundTag meta={meta} />
        <div style={{ marginTop: "auto" }}>
          {!c && goalOnlyWhenMissing ? <span className="note">Goal <b>{usd(meta.goalUsd)}</b></span> : <Progress c={view} />}
        </div>
      </div>
    </Link>
  );
}

export function StatusChip({ inv, required }: { inv: InvoiceView; required?: number }) {
  if (inv.status === "paid" && inv.fast)
    return <span className="chip ok" title="Paid by one signer on the disaster fast path, then reviewed by the AI Auditor">{inv.audited ? `Paid fast · audited later, risk ${inv.aiScore}` : "Paid fast · audit pending"}</span>;
  if (inv.status === "paid") return <span className="chip ok">Paid</span>;
  if (inv.status === "voided") return <span className="chip" title="The campaign ended before this invoice was paid">Void: campaign ended</span>;
  if (inv.status === "vetoed") return <span className="chip bad">Vetoed</span>;
  if (inv.withdrawn) return <span className="chip" title={inv.withdrawn.reason}>Withdrawn by the charity</span>;
  if (!inv.audited) return <span className="chip">Awaiting Auditor</span>;
  if (inv.aiHeld) return <span className="chip bad">Held by AI · {inv.approvals.length}/{required ?? "all"}</span>;
  return <span className="chip warn">Pending · {inv.approvals.length}/{required ?? "?"}</span>;
}

export function TxLink({ sig, label = "View tx" }: { sig: string; label?: string }) {
  return (
    <a className="x" href={explorer("tx", sig)} target="_blank" rel="noreferrer">
      {label} ↗
    </a>
  );
}

export function AddrLink({ addr, children }: { addr: string; children: React.ReactNode }) {
  return (
    <a className="x mono" href={explorer("address", addr)} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}

export { campaignName } from "@/lib/catalog";

export function ago(unix: number) {
  const s = Math.max(1, Math.floor(Date.now() / 1000 - unix));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}
