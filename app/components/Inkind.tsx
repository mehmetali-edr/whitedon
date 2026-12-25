"use client";
// In-kind giving UI: need lists, the pledge box with the auditor's live check, and shipment
// cards with their delivery timeline and the charity-signed receipt on Solana (memo).
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { campaignName, metaById } from "@/lib/catalog";
import { usd } from "@/lib/chain";
import { itemValue, remaining, STATUS_LABEL } from "@/lib/inkindTypes";
import { inkindAction, setInkindAddress, useInkind, type PublicShipment } from "@/lib/useInkind";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { TxLink, ago } from "./Bits";
import { Glyph } from "./Glyph";

const city = (campaign: number) => metaById(campaign)?.location.split(",")[0] ?? "the depot";
const ctitle = (campaign: number) => campaignName(campaign);

/** The connected Solana wallet, kept in step with the in-kind poller. */
export function useInkindWallet() {
  const { publicKey } = useWallet();
  const { setVisible } = useWalletModal();
  const address = publicKey?.toBase58() ?? null;
  useEffect(() => setInkindAddress(address), [address]);
  return { address, connect: async () => setVisible(true) };
}

export function NeedList({ campaign, onPick }: { campaign: number; onPick?: (item: string) => void }) {
  const data = useInkind();
  const needs = data?.needs.filter((n) => n.campaign === campaign) ?? [];
  if (!data) return <div className="note">Loading the need list…</div>;
  if (!needs.length) return <div className="note">This campaign is not taking goods right now; you can give money instead.</div>;
  return (
    <div className="grid" style={{ gap: 12 }}>
      {needs.map((n) => {
        const onWay = data.shipments.filter((s) => s.campaign === campaign && s.item === n.item && s.status !== "received").reduce((a, s) => a + s.qty, 0);
        const left = remaining({ needs: data.needs, shipments: data.shipments }, campaign, n.item);
        return (
          <div key={n.item} className="need">
            <div className="row between wrap" style={{ gap: 8 }}>
              <b>{n.item}</b>
              <span className="note">{n.received} / {n.target} arrived{onWay ? ` · ${onWay} on the way` : ""}</span>
            </div>
            <div className="need-bar">
              <i className="got" style={{ width: Math.min(100, (n.received / n.target) * 100) + "%" }} />
              <i className="way" style={{ width: Math.min(100 - Math.min(100, (n.received / n.target) * 100), (onWay / n.target) * 100) + "%" }} />
            </div>
            <div className="row between">
              <span className={`note ${left === 0 ? "need-full" : ""}`}>{left === 0 ? "Need met ✓" : `${left} more needed`}</span>
              {onPick && left > 0 && <button className="btn ghost sm" onClick={() => onPick(n.item)}>Send</button>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

type Check = { ok: boolean; left: number; note: string; alts: { campaign: number; title: string; city: string; left: number }[] };

export function PledgeBox({ campaign: initial, item: initialItem }: { campaign: number; item?: string }) {
  const data = useInkind();
  const { address, connect } = useInkindWallet();
  const [campaign, setCampaign] = useState(initial);
  const needs = useMemo(() => data?.needs.filter((n) => n.campaign === campaign) ?? [], [data, campaign]);
  const [item, setItem] = useState(initialItem ?? "");
  const [qty, setQty] = useState(10);
  const [check, setCheck] = useState<Check | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [made, setMade] = useState<PublicShipment | null>(null);

  useEffect(() => setCampaign(initial), [initial]);
  useEffect(() => {
    if (initialItem) setItem(initialItem);
  }, [initialItem]);
  useEffect(() => {
    if (needs.length && !needs.some((n) => n.item === item)) setItem(needs[0].item);
  }, [needs, item]);

  // The auditor looks at the pledge as it is typed.
  useEffect(() => {
    if (!item || !(qty > 0)) return;
    const id = setTimeout(async () => {
      try {
        const r = await fetch("/api/inkind", { method: "POST", body: JSON.stringify({ action: "check", campaign, item, qty }) });
        setCheck(await r.json());
      } catch {}
    }, 250);
    return () => clearTimeout(id);
  }, [campaign, item, qty]);

  async function send(c = campaign, q = qty) {
    setBusy(true);
    setErr(null);
    try {
      const j = await inkindAction<{ shipment: PublicShipment }>({ action: "pledge", campaign: c, item, qty: q });
      setMade(j.shipment);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (made) {
    const live = data?.shipments.find((s) => s.code === made.code) ?? made;
    return (
      <div className="grid" style={{ gap: 12 }}>
        <ShipmentCard s={live} />
        <button className="btn ghost sm" style={{ justifySelf: "start" }} onClick={() => setMade(null)}>Send something else</button>
      </div>
    );
  }
  if (!needs.length) return <div className="note">This campaign is not taking goods right now.</div>;
  return (
    <div className="grid" style={{ gap: 12 }}>
      <label className="grid" style={{ gap: 6 }}>
        <span className="note">What will you send?</span>
        <select className="input" value={item} onChange={(e) => setItem(e.target.value)}>
          {needs.map((n) => <option key={n.item} value={n.item}>{n.item}</option>)}
        </select>
      </label>
      <label className="grid" style={{ gap: 6 }}>
        <span className="note">How many?</span>
        <input className="input" type="number" min={1} value={qty} onChange={(e) => setQty(Math.max(1, Math.floor(Number(e.target.value))))} />
      </label>
      {item && <div className="note">Rough value: <b>{usd(itemValue(item, qty))}</b></div>}
      {check && (
        <div className={`verdict ${check.ok ? "fair" : "hold"}`} style={{ fontSize: 13.5 }}>
          <b><Glyph name="shieldCheck" size={14} /> Auditor:</b> {check.note}
          {!check.ok && (
            <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
              {check.left > 0 && address && <button className="btn sm" disabled={busy} onClick={() => { setQty(check.left); send(campaign, check.left); }}>Send only {check.left}</button>}
              {check.alts.slice(0, 2).map((a) => (
                <button key={a.campaign} className="btn ghost sm" disabled={busy} onClick={() => setCampaign(a.campaign)}>
                  {a.title} ({a.city}) · {a.left} needed
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {campaign !== initial && <div className="note">The parcel will go to <b>{ctitle(campaign)}</b>.</div>}
      {!address ? (
        <button className="btn" onClick={() => connect().catch(() => {})}>Connect wallet to pledge</button>
      ) : (
        <button className="btn" disabled={busy || !check?.ok} onClick={() => send()}>
          {busy ? "Preparing…" : `I'll send ${qty} × ${item || "items"}`}
        </button>
      )}
      {err && <div className="verdict hold">{err}</div>}
      <div className="note" style={{ fontSize: 12 }}>You get a shipping code to write on the parcel. Your pledge is tied to your wallet address; when the depot signs for it, the receipt shows up here with a Solana link.</div>
    </div>
  );
}

export function ShipmentCard({ s, depot = false }: { s: PublicShipment; depot?: boolean }) {
  const [tracking, setTracking] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const steps = ["pledged", "shipped", "received"] as const;
  const at = steps.indexOf(s.status);
  const where = city(s.campaign);
  const got = s.receivedQty ?? 0;

  async function ship() {
    setBusy(true);
    setErr(null);
    try {
      await inkindAction({ action: "ship", code: s.code, tracking });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`card pad ship ${s.status}`}>
      <div className="row between wrap" style={{ gap: 8 }}>
        <div>
          <div className="note">{ctitle(s.campaign)} · {s.donorTag} · {ago(Math.floor(s.createdAt / 1000))}</div>
          <b style={{ fontSize: 17 }}>{s.qty} × {s.item}</b>
        </div>
        <span className="ship-code mono" title="Shipping code">{s.code}</span>
      </div>

      <ol className="ship-steps">
        {steps.map((k, i) => (
          <li key={k} className={i <= at ? "on" : ""}><i>{i < at || s.status === "received" ? "✓" : i + 1}</i>{STATUS_LABEL[k]}</li>
        ))}
      </ol>

      {s.status === "pledged" && !depot && s.mine && (
        <div className="grid" style={{ gap: 8 }}>
          <div className="note">
            Send the parcel to <b>sample depot, {where}</b> and write <b className="mono">{s.code}</b> on it.
          </div>
          <div className="row">
            <input className="input" placeholder="Tracking number (optional)" value={tracking} onChange={(e) => setTracking(e.target.value)} />
            <button className="btn sm" disabled={busy} onClick={ship}>I've shipped it</button>
          </div>
          {err && <div className="verdict hold">{err}</div>}
        </div>
      )}
      {s.status === "shipped" && <div className="note">Your parcel is on its way{s.tracking ? ` (tracking ${s.tracking})` : ""}. You'll see it here when the depot signs for it.</div>}
      {s.status === "received" && (
        <div className="ship-done">
          {s.condition === "damaged"
            ? <>The parcel reached {where}, but the depot recorded it as damaged.</>
            : <><b>{got} × {s.item.toLowerCase()} reached {where}!</b> {s.mine && "Thank you."}</>}
          {s.redirect && <div className="note">{s.redirect.qty} surplus moved on to {ctitle(s.redirect.to)}. {s.redirect.memoTx && <TxLink sig={s.redirect.memoTx} />}</div>}
          {s.memoTx && <div className="note">Receipt signed by the charity: <TxLink sig={s.memoTx} label="Verify the delivery" /></div>}
        </div>
      )}
      {s.notes.length > 0 && (
        <details className="audit-more">
          <summary>Auditor notes ({s.notes.length})</summary>
          <ul className="ship-notes">{s.notes.map((n, i) => <li key={i}>{n.replace(/^Auditor: /, "")}</li>)}</ul>
        </details>
      )}
    </div>
  );
}

/** Campaign page block: what the campaign needs, and the pledge box. */
export function InkindSection({ campaign }: { campaign: number }) {
  const data = useInkind();
  const [pick, setPick] = useState<string | undefined>();
  const [open, setOpen] = useState(false);
  if (data && !data.needs.some((n) => n.campaign === campaign)) return null;
  return (
    <div className="card pad grid" style={{ gap: 14 }}>
      <div className="row between wrap" style={{ gap: 8 }}>
        <h2 style={{ fontSize: 19 }}>Give goods instead</h2>
        <Link href="/goods" className="btn ghost sm">My parcels</Link>
      </div>
      <p className="note" style={{ margin: 0 }}>Try sending goods too (a sample need list: please do not post a real parcel). The auditor warns before you send more than is needed, and surplus that arrives is moved on to a campaign that still needs it. The charity signs every receipt on Solana.</p>
      <NeedList campaign={campaign} onPick={(i) => { setPick(i); setOpen(true); }} />
      {open ? (
        <div className="pledge">
          <PledgeBox campaign={campaign} item={pick} />
        </div>
      ) : (
        <button className="btn" style={{ justifySelf: "start" }} onClick={() => setOpen(true)}>Send goods</button>
      )}
    </div>
  );
}
