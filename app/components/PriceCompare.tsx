"use client";
// The price comparison the signers see before they approve: the platform's price index (or the
// pre-disaster baseline in a surge), the supplier quotes behind the order, and the market estimate
// when it is available. Numbers only from the platform's own approved purchases and the quotes.
import { useEffect, useState } from "react";
import { usd } from "@/lib/chain";
import type { PriceCheck } from "@/lib/priceRules";
import type { Quote } from "@/lib/orderTypes";
import { TxLink } from "./Bits";
import { Glyph } from "./Glyph";

type Estimate = { status: "ok"; low: number; high: number; typical: number; note: string } | { status: "off" | "failed"; note: string } | null;

export function usePriceCheck(item: string, unit: string, price: number, campaign?: number, estimate = true) {
  const [data, setData] = useState<{ check: PriceCheck; estimate: Estimate } | null>(null);
  useEffect(() => {
    if (!item || !(price > 0)) return setData(null);
    const ctl = new AbortController();
    const t = setTimeout(() => {
      const q = new URLSearchParams({ item, unit, price: String(price), ...(campaign ? { campaign: String(campaign) } : {}), ...(estimate ? {} : { estimate: "0" }) });
      fetch("/api/prices?" + q, { signal: ctl.signal, cache: "no-store" }).then((r) => r.json()).then((j) => !j.error && setData(j)).catch(() => {});
    }, 300);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [item, unit, price, campaign, estimate]);
  return data;
}

export const levelClass = (l: PriceCheck["level"]) => (l === "hold" ? "hold" : l === "flag" ? "warn" : l === "ok" ? "fair" : "wait");
const LEVEL_TEXT = { ok: "Within the usual price", flag: "Above the usual price: flagged", hold: "Far above the usual price: held", unknown: "No price history yet" } as const;

export default function PriceCompare({ item, unit, unitPrice, campaign, quotes, quoteReason, quotesTx, chosen, compact = false }: {
  item: string; unit: string; unitPrice: number; campaign?: number;
  quotes?: Quote[]; quoteReason?: string; quotesTx?: string; chosen?: number; compact?: boolean;
}) {
  const data = usePriceCheck(item, unit, unitPrice, campaign, !compact);
  const c = data?.check;
  const lowest = quotes?.length ? Math.min(...quotes.map((q) => q.amount)) : null;
  return (
    <div className={`price-compare verdict ${c ? levelClass(c.level) : "wait"}`}>
      <div className="row between wrap" style={{ gap: 8 }}>
        <b><Glyph name="chart" size={14} /> {c ? LEVEL_TEXT[c.level] : "Comparing with the price index…"}</b>
        {c && c.level !== "unknown" && <span className="chip">{c.overPct > 0 ? "+" : ""}{Math.round(c.overPct)}% vs {c.basis === "index" ? "median" : "baseline"}</span>}
      </div>
      {c && <div style={{ marginTop: 4 }}>{c.reason}</div>}
      {c?.stats && !compact && (
        <table className="price-table">
          <tbody>
            <tr><th>{c.basis === "index" ? "Platform index" : `Before ${c.disaster}`}</th><td>median <b>{usd(c.stats.median, 2)}</b> · {usd(c.stats.min, 2)}–{usd(c.stats.max, 2)} · {c.stats.count} purchases{c.stats.seedCount ? ` (${c.stats.seedCount} demo seed)` : ""} · last {c.stats.lastDate}</td></tr>
            {c.current && <tr><th>Now (surge)</th><td>median {usd(c.current.median, 2)} · {c.current.count} purchases. In a disaster, prices are judged against the time before it.</td></tr>}
            <tr><th>This purchase</th><td><b>{usd(unitPrice, 2)}</b> per {c.unit}</td></tr>
            {data?.estimate && <tr><th>Market estimate</th><td>{data.estimate.status === "ok" ? <>{usd(data.estimate.low, 2)}–{usd(data.estimate.high, 2)}, typical {usd(data.estimate.typical, 2)} <span className="chip">estimate</span> {data.estimate.note}</> : <span className="note">{data.estimate.note}</span>}</td></tr>}
          </tbody>
        </table>
      )}
      {quotes && quotes.length > 0 && !compact && (
        <div className="grid" style={{ gap: 4, marginTop: 8 }}>
          <b style={{ fontSize: 13.5 }}>Supplier quotes {quotesTx && <TxLink sig={quotesTx} label="quote hashes on Solana" />}</b>
          {[...quotes].sort((a, b) => a.amount - b.amount).map((q) => (
            <div key={q.supplier + ":" + q.amount} className="row between note" style={{ gap: 8 }}>
              <span>{q.supplierName}{q.supplier === chosen ? " · chosen" : ""}{q.amount === lowest ? " · lowest" : ""}</span>
              <span><b>{usd(q.amount, 2)}</b>{q.sha256 && <span className="mono" title={q.sha256}> · {q.sha256.slice(0, 8)}…</span>}</span>
            </div>
          ))}
          {quoteReason && <div className="note"><b>Why not the lowest:</b> {quoteReason}</div>}
        </div>
      )}
    </div>
  );
}
