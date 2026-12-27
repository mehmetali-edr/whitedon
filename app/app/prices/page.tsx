"use client";
// Public price index: what the platform has actually paid per item and unit, across charities,
// and the pre-disaster baselines used during a surge. Demo seed points are labelled as such.
import { useEffect, useState } from "react";
import Link from "next/link";
import { usd } from "@/lib/chain";
import type { Disaster } from "@/lib/priceRules";

type Row = { item: string; unit: string; median: number; min: number; max: number; count: number; seedCount: number; realCount: number; lastDate: string | null; baselines: { disaster: string; baseline: number; surge: number; surgeCount: number }[] };
type Data = { rows: Row[]; disasters: Disaster[]; rules: { flagOver: number; holdOver: number; quoteThreshold: number; minQuotes: number }; counts: { seed: number; demo?: number; invoices: number; total?: number; lastDate?: string | null } };

export default function Prices() {
  const [d, setD] = useState<Data | null>(null);
  useEffect(() => {
    fetch("/api/prices", { cache: "no-store" }).then((r) => r.json()).then(setD).catch(() => {});
  }, []);
  return (
    <>
      <div className="section-title page-hero">
        <div>
          <h1 style={{ fontSize: 30 }}>What a blanket really costs</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 720 }}>
            Every invoice the signers approved becomes a price point, shared by all charities on the platform. A new order or invoice is compared with the median for the same
            item and unit: more than {d ? Math.round(d.rules.flagOver * 100) : 20}% above is flagged with an explanation, more than {d ? Math.round(d.rules.holdOver * 100) : 50}% is held until every signer has seen the comparison.
            After a disaster, local prices surge, so purchases there are compared with the price before it.
          </p>
        </div>
      </div>

      {d && (
        <div className="kpis" style={{ marginBottom: 16 }}>
          <div className="stat"><b>{d.counts.invoices}</b><span>approved invoice prices</span></div>
          <div className="stat"><b>{d.counts.seed + (d.counts.demo ?? 0)}</b><span>demo points (seed {d.counts.seed}, sample campaigns {d.counts.demo ?? 0})</span></div>
          <div className="stat"><b>${d.rules.quoteThreshold.toLocaleString("en-US")}</b><span>orders above this need {d.rules.minQuotes}+ quotes</span></div>
        </div>
      )}

      <div className="card pad" style={{ overflowX: "auto" }}>
        {!d && <div className="note">Loading…</div>}
        {d && (
          <table className="org-table">
            <thead>
              <tr><th>Item</th><th>Unit</th><th>Median</th><th>Range</th><th>Points</th><th>Last</th><th>Disaster baseline</th></tr>
            </thead>
            <tbody>
              {!d.rows.length && (
                <tr><td colSpan={7} className="note">{d.counts.total ? `No purchase in the last 365 days. ${d.counts.total} older points are kept (latest ${d.counts.lastDate}); they are not used to judge a new price.` : "No prices yet. The first paid invoices will start the index."}</td></tr>
              )}
              {d.rows.map((r) => (
                <tr key={r.item + r.unit}>
                  <td><b>{r.item}</b></td>
                  <td>{r.unit}</td>
                  <td><b>{usd(r.median, 2)}</b></td>
                  <td>{usd(r.min, 2)}–{usd(r.max, 2)}</td>
                  <td>{r.realCount} real · <span className="note">{r.seedCount} demo</span></td>
                  <td>{r.lastDate}</td>
                  <td>{r.baselines.length ? r.baselines.map((b) => <span key={b.disaster} className="note">before {usd(b.baseline, 2)} → after {usd(b.surge, 2)} ({Math.round((b.surge / b.baseline - 1) * 100)}%)</span>) : <span className="note">–</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="grid" style={{ gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", marginTop: 16 }}>
        <div className="card pad grid" style={{ gap: 8 }}>
          <h3 style={{ fontSize: 17 }}>How a price is checked</h3>
          <ol className="try-links note">
            <li>The charity places a purchase order; its hash goes on Solana with the date.</li>
            <li>Above ${d?.rules.quoteThreshold.toLocaleString("en-US") ?? "2,500"}, it attaches {d?.rules.minQuotes ?? 2}+ supplier quotes. Picking one that isn&apos;t the lowest needs a written reason.</li>
            <li>The unit price is compared with this index (or the pre-disaster baseline).</li>
            <li>The invoice must match the order. The signers see the comparison before they approve.</li>
          </ol>
        </div>
        <div className="card pad grid" style={{ gap: 8 }}>
          <h3 style={{ fontSize: 17 }}>Disasters on record</h3>
          {d?.disasters.map((x) => (
            <div key={x.id} className="note">
              <b>{x.name}</b> from {x.start}, {x.days} days · {x.cities.join(", ")}. Purchases there are compared with the 180 days before.
            </div>
          ))}
          <div className="note" style={{ fontSize: 12 }}>
            Seed points are made-up demo data so the index has history before real invoices exist. There is no scraping of shops. A market estimate from Gemini with web search is shown on the review page only when the API plan allows it.
          </div>
          <Link className="x note" href="/orders">Place a purchase order →</Link>
        </div>
      </div>
    </>
  );
}
