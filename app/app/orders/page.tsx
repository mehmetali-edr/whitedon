"use client";
// Charity: place purchase orders BEFORE buying. Each order's hash goes on Solana; the supplier
// confirms it; the invoice must then match it; the delivery photo comes before any approval; the
// program pays the supplier's wallet directly.
import { useState } from "react";
import Link from "next/link";
import { CAMPAIGNS } from "@/lib/catalog";
import { explorer, usd } from "@/lib/chain";
import { SUPPLIERS } from "@/lib/suppliers";
import { ITEMS } from "@/lib/inkindTypes";
import { STATUS_TEXT, unitOf } from "@/lib/orderTypes";
import { OrderSteps } from "@/components/OrderSteps";
import { orderPost, useOrders, type OrderView } from "@/lib/useOrders";
import { TxLink, ago, campaignName } from "@/components/Bits";

export default function Orders() {
  const orders = useOrders();
  const [made, setMade] = useState<{ order: OrderView; code: string } | null>(null);
  const [filter, setFilter] = useState<number | 0>(0);
  const list = (orders ?? []).filter((o) => !filter || o.campaign === filter);

  return (
    <>
      <div className="section-title page-hero">
        <div>
          <span className="eyebrow">Charities · Purchase orders</span>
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
        <NewOrder onMade={setMade} />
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
        {o.invoice && <Link className="x" href={`/track/${o.invoice}`}>Invoice timeline →</Link>}
        {!o.confirm && o.status === "open" && <Link className="x" href={`/supplier/${o.id}`}>Supplier page →</Link>}
      </div>
      {o.invoiceView && (
        <div className="note">
          Invoice {usd(o.invoiceView.amount, 2)} · AI risk {o.invoiceView.aiScore}/100{o.invoiceView.aiHeld ? " · HELD" : ""} · {o.invoiceView.approvals} approval(s)
          {o.delivery?.length ? <> · 📷 delivery photo {o.delivery[0].tx && <a className="x" href={explorer("tx", o.delivery[0].tx)} target="_blank" rel="noreferrer">on Solana ↗</a>}</> : " · no delivery photo yet"}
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

function NewOrder({ onMade }: { onMade: (m: { order: OrderView; code: string }) => void }) {
  const [campaign, setCampaign] = useState(1);
  const [supplier, setSupplier] = useState(0);
  const [item, setItem] = useState(ITEMS[3].name);
  const [qty, setQty] = useState(60);
  const [unitPrice, setUnitPrice] = useState(18);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const unit = unitOf(item);

  async function place() {
    setBusy(true);
    setErr(null);
    try {
      const j = await orderPost<{ order: OrderView; code: string }>({ action: "create", campaign, supplier, line: { item, unit, qty, unitPrice } });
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
          {CAMPAIGNS.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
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
      <button className="btn" disabled={busy} onClick={place}>{busy ? "Signing the order on Solana…" : "Place the order"}</button>
      {err && <div className="verdict hold">{err}</div>}
      <Link className="note x" href="/review">Then submit the supplier&apos;s invoice against it →</Link>
    </aside>
  );
}
