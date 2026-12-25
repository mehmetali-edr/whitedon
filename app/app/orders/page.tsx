"use client";
// Charity: place purchase orders BEFORE buying. Each order's hash goes on Solana; the supplier
// confirms it; the invoice must then match it; the delivery photo comes before any approval; the
// program pays the supplier's wallet directly.
import RoleGate from "@/components/RoleGate";
import { useState } from "react";
import Link from "next/link";
import { CAMPAIGNS, type CampaignMeta } from "@/lib/catalog";
import { NOT_WIRED, ownRun } from "@/lib/ownCampaign";
import { useChain } from "@/lib/useChain";
import { useSession } from "@/lib/useSession";
import { explorer, usd } from "@/lib/chain";
import { SUPPLIERS } from "@/lib/suppliers";
import { ITEMS } from "@/lib/inkindTypes";
import { STATUS_TEXT, unitOf } from "@/lib/orderTypes";
import { OrderSteps } from "@/components/OrderSteps";
import { orderPost, useOrders, type OrderView } from "@/lib/useOrders";
import { TxLink, ago, campaignName } from "@/components/Bits";
import PriceCompare from "@/components/PriceCompare";
import { QUOTE_THRESHOLD, MIN_QUOTES, quoteChecks } from "@/lib/priceRules";
import { sha256File } from "@/lib/memo";
import { Glyph } from "@/components/Glyph";

export default function OrdersPage() {
  return (
    <RoleGate need="charity" title="Purchase orders">
      <Orders />
    </RoleGate>
  );
}

function Orders() {
  const orders = useOrders();
  const [made, setMade] = useState<{ order: OrderView; code: string } | null>(null);
  const { roles } = useSession();
  const { state } = useChain();
  // Orders are signed with the samples' test key, so only the samples can place them.
  const runs = CAMPAIGNS.filter((m) => roles.charity.includes(m.id) && !state?.campaigns.some((c) => c.id === m.id && ownRun(c)));
  const [filter, setFilter] = useState<number | 0>(0);
  const list = (orders ?? []).filter((o) => !filter || o.campaign === filter);

  return (
    <>
      <div className="section-title page-hero">
        <div>
          <h1 style={{ fontSize: 30 }}>Order first, then buy</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 720 }}>
            An old receipt can&apos;t pass here. The order is put on Solana (its hash, with the date) before anything is bought. The supplier confirms it with its own wallet or a
            one-time code. Only an invoice that matches an open order goes through without a hold: same supplier, same item, no more units, no higher price, dated on or after the order.
            Signers see the delivery photo before they approve, and the program pays the supplier&apos;s wallet directly.
          </p>
        </div>
      </div>

      <div className="c-grid" style={{ marginTop: 0 }}>
        <div className="grid" style={{ gap: 14, alignContent: "start" }}>
          {made && <NewOrderCard made={made} onClose={() => setMade(null)} />}
          <div className="row between wrap" style={{ gap: 8 }}>
            <h2 style={{ fontSize: 19 }}>Orders</h2>
            <select className="input" style={{ width: "auto" }} value={filter} onChange={(e) => setFilter(Number(e.target.value))}>
              <option value={0}>All campaigns</option>
              {CAMPAIGNS.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
          </div>
          {!orders && <div className="card pad note">Loading…</div>}
          {orders && list.length === 0 && <div className="card pad note">No orders yet. Place one on the right.</div>}
          {list.map((o) => <OrderCard key={o.id} o={o} />)}
        </div>
        {runs.length ? <NewOrder runs={runs} onMade={setMade} /> : (
          <aside className="card pad grid" style={{ gap: 8, alignContent: "start" }}>
            <h3 style={{ fontSize: 18 }}>New purchase order</h3>
            <div className="note">{NOT_WIRED} You can post the supplier&apos;s invoice without an order: <Link className="x" href="/review">Invoice review →</Link></div>
          </aside>
        )}
      </div>
    </>
  );
}

function NewOrderCard({ made, onClose }: { made: { order: OrderView; code: string }; onClose: () => void }) {
  const [copied, setCopied] = useState<string | null>(null);
  const link = typeof location !== "undefined" ? `${location.origin}/supplier/${made.order.id}` : `/supplier/${made.order.id}`;
  const copy = (k: string, t: string) => navigator.clipboard?.writeText(t).then(() => setCopied(k));
  return (
    <div className="card pad grid verdict fair" style={{ gap: 10 }}>
      <b style={{ fontSize: 17 }}>Order {made.order.id} is on chain. Send it to {made.order.supplierName}.</b>
      <div className="note">The supplier opens the link and confirms with its own wallet. No wallet? Give them the one-time code by phone; it is shown only now.</div>
      <div className="row wrap" style={{ gap: 8, alignItems: "center" }}>
        <span className="mono chip">{link}</span>
        <button className="btn ghost sm" onClick={() => copy("link", link)}>{copied === "link" ? "Copied ✓" : "Copy link"}</button>
      </div>
      <div className="row wrap" style={{ gap: 8, alignItems: "center" }}>
        <span className="note">One-time code</span>
        <b className="mono" style={{ fontSize: 22, letterSpacing: 4 }}>{made.code}</b>
        <button className="btn ghost sm" onClick={() => copy("code", made.code)}>{copied === "code" ? "Copied ✓" : "Copy code"}</button>
      </div>
      <button className="btn ghost sm" style={{ justifySelf: "start" }} onClick={onClose}>Done</button>
    </div>
  );
}

function OrderCard({ o }: { o: OrderView }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState("");
  async function cancel() {
    setBusy(true);
    setErr(null);
    try {
      await orderPost({ action: "cancel", id: o.id, reason });
      setCancelling(false);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={`card pad grid ${o.status === "cancelled" ? "muted" : ""}`} style={{ gap: 10 }}>
      <div className="row between wrap" style={{ gap: 8 }}>
        <div>
          <div className="note">{campaignName(o.campaign)} · {o.supplierName} · placed {ago(Math.floor(o.createdAt / 1000))}</div>
          <b style={{ fontSize: 17 }}>{o.line.qty} × {o.line.item} @ {usd(o.line.unitPrice, 2)} / {o.line.unit}</b>
          <div className="note">Total <b>{usd(o.total, 2)}</b> · order date {o.date}</div>
        </div>
        <div className="grid" style={{ justifyItems: "end", gap: 4 }}>
          <span className="ship-code mono">{o.id}</span>
          <span className={`chip ${o.status === "paid" ? "ok" : o.status === "cancelled" || o.status === "vetoed" ? "bad" : "warn"}`}>{STATUS_TEXT[o.status]}</span>
        </div>
      </div>
      {o.status !== "cancelled" && <OrderSteps o={o} />}
      <div className="row wrap note" style={{ gap: 12 }}>
        <span>Order hash on Solana: <TxLink sig={o.anchorTx} label="po memo" /></span>
        {o.confirm && <span>Supplier confirmed {o.confirm.by === "wallet" ? "with its wallet" : o.confirm.by === "code" ? "with the one-time code" : "(demo key)"}: <TxLink sig={o.confirm.tx} label="confirm memo" /></span>}
        {o.invoice && <Link className="x" href={`/ledger?q=${o.invoice}`}>Invoice on the ledger →</Link>}
        {!o.confirm && o.status === "open" && <Link className="x" href={`/supplier/${o.id}`}>Supplier page →</Link>}
      </div>
      {o.price && o.price.level !== "unknown" && (
        <div className={`note`} style={{ color: o.price.level === "hold" ? "var(--bad)" : o.price.level === "flag" ? "var(--warn)" : undefined }}>
          <Glyph name="chart" size={13} /> At order time: {o.price.reason}
        </div>
      )}
      {o.quotes?.length ? (
        <div className="note">
          {o.quotes.length} quote(s): {[...o.quotes].sort((a, b) => a.amount - b.amount).map((q) => `${q.supplierName.split(" ")[0]} ${usd(q.amount)}`).join(" · ")}
          {o.quoteReason && <> · <b>Why not the lowest:</b> {o.quoteReason}</>}
          {o.quotesTx && <> · <TxLink sig={o.quotesTx} label="quotes memo" /></>}
        </div>
      ) : null}
      {o.invoiceView && (
        <div className="note">
          Invoice {usd(o.invoiceView.amount, 2)} · AI risk {o.invoiceView.aiScore}/100{o.invoiceView.aiHeld ? " · HELD" : ""} · {o.invoiceView.approvals} approval(s)
          {o.delivery?.length ? <> · <Glyph name="camera" size={13} /> delivery photo {o.delivery[0].tx && <a className="x" href={explorer("tx", o.delivery[0].tx)} target="_blank" rel="noreferrer">on Solana ↗</a>}</> : " · no delivery photo yet"}
        </div>
      )}
      {o.cancel && <div className="note">Cancelled: {o.cancel.reason} · <TxLink sig={o.cancel.tx} label="cancel memo" /></div>}
      {!o.invoice && o.status !== "cancelled" && (
        cancelling ? (
          <div className="row wrap" style={{ gap: 8 }}>
            <input className="input" style={{ flex: 1 }} placeholder="Why cancel? (signed on chain)" value={reason} onChange={(e) => setReason(e.target.value)} />
            <button className="btn danger sm" disabled={busy || reason.trim().length < 5} onClick={cancel}>{busy ? "Signing…" : "Cancel order"}</button>
            <button className="btn ghost sm" onClick={() => setCancelling(false)}>Keep</button>
          </div>
        ) : (
          <button className="btn ghost sm" style={{ justifySelf: "start" }} onClick={() => setCancelling(true)}>Cancel…</button>
        )
      )}
      {err && <div className="verdict hold">{err}</div>}
    </div>
  );
}

function NewOrder({ runs, onMade }: { runs: CampaignMeta[]; onMade: (m: { order: OrderView; code: string }) => void }) {
  const [campaign, setCampaign] = useState(runs[0].id);
  const [supplier, setSupplier] = useState(0);
  const [item, setItem] = useState(ITEMS[3].name);
  const [qty, setQty] = useState(60);
  const [unitPrice, setUnitPrice] = useState(18);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [quotes, setQuotes] = useState<{ supplier: number; amount: number | ""; name?: string; sha256?: string }[]>([]);
  const [reason, setReason] = useState("");
  const unit = unitOf(item);
  const total = Math.round(qty * unitPrice * 100) / 100;
  const needQuotes = total > QUOTE_THRESHOLD;
  const qIn = quotes.map((q) => ({ ...q, amount: Number(q.amount) || 0 }));
  const qc = quoteChecks(total, supplier, qIn, reason);
  const setQ = (i: number, p: Partial<(typeof quotes)[number]>) => setQuotes(quotes.map((q, j) => (j === i ? { ...q, ...p } : q)));
  const addQuote = () =>
    setQuotes([...quotes, { supplier: quotes.length === 0 ? supplier : (supplier + quotes.length) % SUPPLIERS.length, amount: quotes.length === 0 ? total : "" }]);

  async function place() {
    setBusy(true);
    setErr(null);
    try {
      const j = await orderPost<{ order: OrderView; code: string }>({ action: "create", campaign, supplier, line: { item, unit, qty, unitPrice }, quotes: quotes.length ? qIn : undefined, quoteReason: reason });
      onMade(j);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside className="card pad grid" style={{ gap: 12, position: "sticky", top: 90, alignContent: "start" }}>
      <h3 style={{ fontSize: 18 }}>New purchase order</h3>
      <div className="note">Acting as the charity. The order&apos;s hash is signed on Solana with today&apos;s date.</div>
      <label className="grid" style={{ gap: 6 }}><span className="note">Campaign</span>
        <select className="input" value={campaign} onChange={(e) => setCampaign(Number(e.target.value))}>
          {runs.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
        </select></label>
      <label className="grid" style={{ gap: 6 }}><span className="note">Supplier (paid directly)</span>
        <select className="input" value={supplier} onChange={(e) => setSupplier(Number(e.target.value))}>
          {SUPPLIERS.map((s, i) => <option key={s.key} value={i}>{s.name} · VKN {s.vkn}</option>)}
        </select></label>
      <label className="grid" style={{ gap: 6 }}><span className="note">Item</span>
        <select className="input" value={item} onChange={(e) => setItem(e.target.value)}>
          {ITEMS.map((x) => <option key={x.name} value={x.name}>{x.name}</option>)}
        </select></label>
      <div className="row">
        <label className="grid" style={{ gap: 6, flex: 1 }}><span className="note">Qty ({unit})</span>
          <input className="input" type="number" min={1} value={qty} onChange={(e) => setQty(Math.max(1, Math.floor(Number(e.target.value))))} /></label>
        <label className="grid" style={{ gap: 6, flex: 1 }}><span className="note">Unit price ($)</span>
          <input className="input" type="number" min={0.01} step={0.01} value={unitPrice} onChange={(e) => setUnitPrice(Number(e.target.value))} /></label>
      </div>
      <div className="row between"><span className="note">Total</span><b>{usd(qty * unitPrice, 2)}</b></div>
      <PriceCompare item={item} unit={unit} unitPrice={unitPrice} campaign={campaign} compact />
      {(needQuotes || quotes.length > 0) && (
        <div className="grid" style={{ gap: 8 }}>
          <b style={{ fontSize: 14 }}>
            Supplier quotes {needQuotes ? `(required above $${QUOTE_THRESHOLD.toLocaleString("en-US")}: at least ${MIN_QUOTES})` : "(optional)"}
          </b>
          {quotes.map((q, i) => (
            <div key={i} className="quote-row">
              <select className="input" value={q.supplier} onChange={(e) => setQ(i, { supplier: Number(e.target.value) })}>
                {SUPPLIERS.map((s, k) => <option key={s.key} value={k}>{s.name}</option>)}
              </select>
              <input className="input" type="number" min={0} step={0.01} placeholder="Quote total $" value={q.amount} onChange={(e) => setQ(i, { amount: e.target.value === "" ? "" : Number(e.target.value) })} />
              <label className="btn ghost sm" style={{ cursor: "pointer" }} title={q.sha256}>
                {q.sha256 ? `✓ ${q.name?.slice(0, 14)}` : "Quote file"}
                <input type="file" accept="application/pdf,image/*" style={{ display: "none" }} onChange={async (e) => { const f = e.target.files?.[0]; if (f) setQ(i, { name: f.name, sha256: await sha256File(f) }); }} />
              </label>
              <button className="chip" aria-label="Remove quote" onClick={() => setQuotes(quotes.filter((_, j) => j !== i))}>✕</button>
            </div>
          ))}
          {quotes.length < 3 && <button className="btn ghost sm" style={{ justifySelf: "start" }} onClick={addQuote}>＋ Add a quote</button>}
          {quotes.some((q) => q.supplier === supplier) && !qc.chosenIsLowest && (
            <label className="grid" style={{ gap: 4 }}>
              <span className="note">The chosen supplier is not the lowest quote. Why? (the signers see this)</span>
              <textarea className="input" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. The lowest bidder can deliver only in 3 weeks; families need tents this week." />
            </label>
          )}
          {qc.needed && qc.errors.length > 0 && <div className="note" style={{ color: "var(--warn)" }}>{qc.errors.join(" ")}</div>}
          <div className="note" style={{ fontSize: 12 }}>Only the files&apos; SHA-256 fingerprints are kept; they go on Solana in one memo with the order.</div>
        </div>
      )}
      {!needQuotes && quotes.length === 0 && <button className="chip" style={{ justifySelf: "start" }} onClick={addQuote}>＋ Add supplier quotes</button>}
      <button className="btn" disabled={busy || (needQuotes && !qc.ok)} onClick={place}>{busy ? "Signing the order on Solana…" : "Place the order"}</button>
      {err && <div className="verdict hold">{err}</div>}
      <Link className="note x" href="/review">Then submit the supplier&apos;s invoice against it →</Link>
    </aside>
  );
}
