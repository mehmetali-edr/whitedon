"use client";
// Supplier's page for one purchase order: check what was ordered (and its hash on Solana), then
// confirm it with the supplier's own wallet, or with the one-time code the charity gave by phone.
import { use, useEffect, useState } from "react";
import Link from "next/link";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { short, usd } from "@/lib/chain";
import { sha256Hex } from "@/lib/memo";
import { sendMemo } from "@/lib/walletMemo";
import { STATUS_TEXT } from "@/lib/orderTypes";
import { orderPost, refreshOrders, useOrders } from "@/lib/useOrders";
import { TxLink, campaignName } from "@/components/Bits";
import { OrderSteps } from "@/components/OrderSteps";
import { useChain } from "@/lib/useChain";
import { Glyph } from "@/components/Glyph";

export default function SupplierOrder({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const orders = useOrders();
  const o = orders?.find((x) => x.id === id.toUpperCase());
  const { connection } = useConnection();
  const wallet = useWallet();
  const { setVisible } = useWalletModal();
  const me = wallet.publicKey?.toBase58();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [hashOk, setHashOk] = useState<boolean | null>(null);
  const { state } = useChain();
  // v6 new rules: the supplier confirms only in its own (desk-verified) wallet; no code, no demo key.
  const newRules = !!o && !!state?.campaigns.find((c) => c.id === o.campaign)?.rules;

  useEffect(() => {
    if (o) sha256Hex(o.record).then((h) => setHashOk(h === o.hash));
  }, [o]);

  if (!orders) return <div className="card pad note">Loading…</div>;
  if (!o) return <div className="card pad">Order {id} not found. <Link className="x" href="/orders">All orders</Link></div>;

  async function run(kind: string, f: () => Promise<unknown>) {
    setBusy(kind);
    setErr(null);
    try {
      await f();
      await refreshOrders();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  const byWallet = () =>
    run("wallet", async () => {
      const sig = await sendMemo(connection, wallet, o.confirmText);
      await orderPost({ action: "confirm-wallet", id: o.id, sig });
    });
  const isSupplier = me === o.supplierKey;

  return (
    <div className="grid" style={{ gap: 14, maxWidth: 680, margin: "0 auto" }}>
      <div className="card pad grid" style={{ gap: 6 }}>
        <h1 style={{ fontSize: 24 }}>{o.id}: {o.line.qty} × {o.line.item}</h1>
        <div className="note">{campaignName(o.campaign)} · to <b>{o.supplierName}</b> (VKN {o.vkn}) · wallet <span className="mono">{short(o.supplierKey)}</span></div>
        <div className="row wrap" style={{ gap: 14, marginTop: 6 }}>
          <div className="stat"><b>{usd(o.line.unitPrice, 2)}</b><span>per {o.line.unit}</span></div>
          <div className="stat"><b>{usd(o.total, 2)}</b><span>total</span></div>
          <div className="stat"><b>{o.date}</b><span>order date</span></div>
        </div>
      </div>

      <div className="card pad grid" style={{ gap: 10 }}>
        <div className="row between wrap"><h2 style={{ fontSize: 18 }}>{STATUS_TEXT[o.status]}</h2></div>
        {o.status !== "cancelled" && <OrderSteps o={o} />}
        <div className="note">
          The charity signed this order on Solana before buying: <TxLink sig={o.anchorTx} label="order memo" />.
          {hashOk === true && " The record below hashes to the same fingerprint ✓"}
          {hashOk === false && <> <Glyph name="alert" size={13} /> The record does not match its fingerprint.</>}
        </div>
        <details className="audit-more">
          <summary>Exact record and SHA-256</summary>
          <div className="mono note" style={{ wordBreak: "break-all", fontSize: 11 }}>{o.record}<br />sha256 {o.hash}</div>
        </details>
        {o.cancel && <div className="verdict hold">The charity cancelled this order: {o.cancel.reason}</div>}
      </div>

      {o.confirm ? (
        <div className="card pad verdict fair">
          <b>Confirmed {o.confirm.by === "wallet" ? "with the supplier's wallet" : o.confirm.by === "code" ? "with the one-time code" : "with the supplier's demo key"}.</b>{" "}
          <TxLink sig={o.confirm.tx} label="confirm memo" />
          <div className="note" style={{ marginTop: 6 }}>Deliver the goods, then send the e-invoice (e-Fatura / e-Arşiv) dated on or after {o.date}. It is paid to your wallet once the signers approve the delivery.</div>
        </div>
      ) : o.status === "cancelled" ? null : (
        <div className="card pad grid" style={{ gap: 14 }}>
          <h2 style={{ fontSize: 18 }}>Confirm the order</h2>
          <div className="grid" style={{ gap: 8 }}>
            <b>With your wallet</b>
            <div className="note">Your wallet signs a memo with this order&apos;s fingerprint. Only {o.supplierName}&apos;s wallet ({short(o.supplierKey)}) can confirm it.</div>
            {!me ? (
              <button className="btn" style={{ justifySelf: "start" }} onClick={() => setVisible(true)}>Connect the supplier&apos;s wallet</button>
            ) : (
              <div className="row wrap" style={{ gap: 8, alignItems: "center" }}>
                <button className="btn" disabled={!!busy || !isSupplier} onClick={byWallet}>{busy === "wallet" ? "Waiting for the wallet…" : "Confirm with my wallet"}</button>
                {!isSupplier && <span className="note" style={{ color: "var(--warn)" }}>Connected {short(me)} is not this supplier&apos;s wallet.</span>}
              </div>
            )}
          </div>
          {newRules ? (
            <div className="verdict fair">
              This campaign runs on the <b>new rules</b>: only a supplier verified in the <Link className="x" href="/registry">registry</Link> can confirm, in its own wallet.
              No one-time code from the charity and no server-held key. No wallet yet? Install Phantom (or try the supplier role in the <Link className="x" href="/sandbox">sandbox</Link>), then apply in the registry.
            </div>
          ) : (<>
          <div className="grid" style={{ gap: 8 }}>
            <b>No wallet? Use the one-time code</b>
            <div className="note">The charity gave you a 6-digit code by phone. Five tries.</div>
            <div className="row" style={{ gap: 8 }}>
              <input className="input mono" inputMode="numeric" maxLength={6} placeholder="000000" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} style={{ maxWidth: 160, letterSpacing: 4 }} />
              <button className="btn ghost" disabled={!!busy || code.length !== 6} onClick={() => run("code", () => orderPost({ action: "confirm-code", id: o.id, code }))}>{busy === "code" ? "Checking…" : "Confirm with code"}</button>
            </div>
          </div>
          <div className="note" style={{ borderTop: "1px solid var(--line, rgba(0,0,0,.08))", paddingTop: 10 }}>
            Demo: the three supplier wallets are devnet keys held by the server.{" "}
            <button className="chip" disabled={!!busy} onClick={() => run("demo", () => orderPost({ action: "confirm-demo", id: o.id }))}>{busy === "demo" ? "Signing…" : `Confirm as ${o.supplierName} (demo key)`}</button>
          </div>
          </>)}
          {err && <div className="verdict hold">{err}</div>}
        </div>
      )}
    </div>
  );
}
