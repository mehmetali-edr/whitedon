"use client";
import RoleGate from "@/components/RoleGate";
import { useState } from "react";
import { metaById } from "@/lib/catalog";

import { depotAction, useInkind, type PublicShipment } from "@/lib/useInkind";

import { ShipmentCard } from "@/components/Inkind";
import { Glyph } from "@/components/Glyph";

type Alt = { campaign: number; title: string; city: string; left: number };

export default function DepotPage() {
  return (
    <RoleGate need="charity" title="Depot">
      <Depot />
    </RoleGate>
  );
}

function Depot() {
  const data = useInkind();
  const [code, setCode] = useState("");
  const [qty, setQty] = useState<number | "">("");
  const [cond, setCond] = useState<"ok" | "damaged">("ok");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [alts, setAlts] = useState<Alt[]>([]);
  const [done, setDone] = useState<string | null>(null);

  const isCharity = true; // demo: the charity's depot key is held by the server on devnet
  const found = data?.shipments.find((s) => s.code === code.trim().toUpperCase());
  const incoming = data?.shipments.filter((s) => s.status !== "received") ?? [];
  const recent = data?.shipments.filter((s) => s.status === "received").slice(0, 6) ?? [];
  const last = data?.shipments.find((s) => s.code === done);

  function choose(s: PublicShipment) {
    setCode(s.code);
    setQty(s.qty);
    setErr(null);
  }

  async function receive() {
    setBusy(true);
    setErr(null);
    try {
      const j = await depotAction<{ shipment: PublicShipment; alts: Alt[] }>("receive", { code, qty: Number(qty), condition: cond });
      setDone(j.shipment.code);
      setAlts(j.alts);
      setCode("");
      setQty("");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function redirect(to: number) {
    if (!done) return;
    setBusy(true);
    setErr(null);
    try {
      await depotAction("redirect", { code: done, to });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="section-title page-hero">
        <div>
          <h1 style={{ fontSize: 30 }}>Sign for an incoming parcel</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 680 }}>
            Enter the shipping code on the parcel and confirm the count and condition. The charity signs the receipt with its key: a Solana
            memo transaction carrying the SHA-256 of the receipt record, so the donor and anyone else can verify it. Surplus over the need is flagged by the auditor.
          </p>
        </div>
      </div>

      <div className="c-grid">
        <div className="grid" style={{ gap: 16 }}>
          <div className="card pad grid" style={{ gap: 12 }}>
            <div className="row between wrap" style={{ gap: 8 }}>
              <h2 style={{ fontSize: 19 }}>Receive</h2>
              <span className="note">Signed with the charity&apos;s depot key (devnet demo)</span>
            </div>
            <input className="input mono" placeholder="Shipping code, e.g. WD-7K2QP" value={code} onChange={(e) => { const v = e.target.value.toUpperCase(); setCode(v); const s = data?.shipments.find((x) => x.code === v.trim()); if (s) setQty(s.qty); }} />
            {code && !found && <div className="note">No shipment with this code.</div>}
            {found && (
              <div className="note">
                {metaById(found.campaign)?.title}: <b>{found.qty} × {found.item}</b> pledged{found.status === "received" ? ", already received." : "."}
              </div>
            )}
            <div className="row wrap" style={{ gap: 10 }}>
              <label className="grid" style={{ gap: 4 }}>
                <span className="note">Units arrived</span>
                <input className="input" type="number" min={0} value={qty} onChange={(e) => setQty(e.target.value === "" ? "" : Math.max(0, Math.floor(Number(e.target.value))))} />
              </label>
              <label className="grid" style={{ gap: 4 }}>
                <span className="note">Condition</span>
                <select className="input" value={cond} onChange={(e) => setCond(e.target.value as "ok" | "damaged")}>
                  <option value="ok">Good</option>
                  <option value="damaged">Damaged</option>
                </select>
              </label>
            </div>
            <button className="btn" style={{ justifySelf: "start" }} disabled={busy || !isCharity || !found || found.status === "received" || qty === ""} onClick={receive}>
              {busy ? "Signing on Solana…" : "Sign the receipt"}
            </button>
            {err && <div className="verdict hold">{err}</div>}
          </div>

          {last && (
            <>
              <ShipmentCard s={last} depot depotTools />
              {(last.surplus ?? 0) > 0 && !last.redirect && (
                <div className="card pad grid" style={{ gap: 10 }}>
                  <div className="verdict hold" style={{ fontSize: 13.5 }}>
                    <b><Glyph name="shieldCheck" size={14} /> Auditor:</b> {last.surplus} × {last.item.toLowerCase()} are over this campaign's need. Don't let them sit in the depot; send them where they are needed.
                  </div>
                  {alts.length === 0 && <div className="note">No other campaign needs this item right now; the surplus stays in the depot.</div>}
                  {alts.slice(0, 3).map((a) => (
                    <div className="li" key={a.campaign}>
                      <span>{a.title} ({a.city}) · {a.left} needed</span>
                      <button className="btn sm" disabled={busy || !isCharity} onClick={() => redirect(a.campaign)}>Move surplus</button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
          {recent.filter((s) => !s.depotPhoto && s.code !== done).slice(0, 3).map((s) => <ShipmentCard key={s.code} s={s} depot depotTools />)}
        </div>

        <aside className="stack" style={{ position: "sticky", top: 90 }}>
          <div className="card pad">
            <h3 style={{ fontSize: 16, marginBottom: 6 }}>Expected parcels</h3>
            {incoming.length === 0 && <div className="note">Nothing on the way.</div>}
            {incoming.map((s) => (
              <div className="li" key={s.code}>
                <div style={{ minWidth: 0 }}>
                  <b className="mono">{s.code}</b>
                  <div className="note">{s.qty} × {s.item} · {metaById(s.campaign)?.location.split(",")[0]} · {s.status === "shipped" ? "shipped" : "pledged"}</div>
                </div>
                <button className="btn ghost sm" onClick={() => choose(s)}>Pick</button>
              </div>
            ))}
          </div>
          {recent.length > 0 && (
            <div className="card pad">
              <h3 style={{ fontSize: 16, marginBottom: 6 }}>Recent receipts</h3>
              {recent.map((s) => (
                <div className="li" key={s.code}>
                  <span className="mono">{s.code}</span>
                  <span className="note">{s.receivedQty} × {s.item}{s.surplus ? ` · ${s.surplus} over` : ""}</span>
                </div>
              ))}
            </div>
          )}
        </aside>
      </div>
    </>
  );
}
