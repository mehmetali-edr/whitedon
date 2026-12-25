"use client";
// Last-mile hand-offs: the charity makes a code + QR for a distribution point; the campaign page and
// the tracker show what recipients confirmed (count and condition only, no personal data).
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import Link from "next/link";
import { ownRun } from "@/lib/ownCampaign";
import { usd } from "@/lib/chain";
import { useChain } from "@/lib/useChain";
import { useSession } from "@/lib/useSession";
import { useInkind } from "@/lib/useInkind";
import type { HandoffView } from "@/lib/lastmile";
import { TxLink, ago, campaignName } from "./Bits";

export function useHandoffs(q: string) {
  const [l, setL] = useState<HandoffView[] | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    fetch("/api/lastmile?" + q, { cache: "no-store" }).then((r) => r.json()).then((j) => setL(j.handoffs ?? [])).catch(() => setL([]));
  }, [q, n]);
  return { list: l, reload: () => setN((x) => x + 1) };
}

export function HandoffRow({ h }: { h: HandoffView }) {
  const got = h.confirmations.reduce((a, c) => a + c.count, 0);
  const damaged = h.confirmations.filter((c) => c.condition !== "ok").length;
  return (
    <div className="li">
      <div>
        <b>{h.label}</b> · {got}/{h.expected} confirmed at the distribution point
        <div className="note">
          {h.id} · made {ago(h.createdAt / 1000)}{h.tx && <> · <TxLink sig={h.tx} label="code on chain" /></>}
          {h.confirmations.slice(-3).map((c) => (
            <span key={c.sha256}> · {c.count} {c.condition === "ok" ? "received" : c.condition} by {c.method === "wallet" ? "a wallet" : "code"} (confirmed via the charity, not independent) {ago(c.at / 1000)}{c.tx && <> (<TxLink sig={c.tx} label="proof" />)</>}</span>
          ))}
          {damaged > 0 && <span style={{ color: "var(--bad)" }}> · {damaged} report{damaged > 1 ? "s" : ""} of damage or missing items</span>}
        </div>
      </div>
      <span className={`chip ${got >= h.expected ? "ok" : "warn"}`}>{got >= h.expected ? "Delivered" : "In progress"}</span>
    </div>
  );
}

/** Campaign page: the public last-mile record. */
export function LastMileSection({ campaign }: { campaign: number }) {
  const { list } = useHandoffs("campaign=" + campaign);
  if (!list?.length) return null;
  return (
    <div className="card pad grid" style={{ gap: 8 }}>
      <h2 style={{ fontSize: 19 }}>Last mile: confirmed at the distribution point</h2>
      <div className="note">Recipients or field volunteers confirm with a one-time code or their wallet. Only counts and the condition are recorded, each as a hash on Solana. These codes come from the charity, so they count as <b>confirmed by the charity, not independent</b>; an independent confirmation comes from a desk-verified delivery witness (see the invoices above).</div>
      {list.map((h) => <HandoffRow key={h.id} h={h} />)}
    </div>
  );
}

/** Charity side: make a hand-off code for paid goods or received in-kind items. */
export function LastMileCreate() {
  const { state } = useChain();
  const inkind = useInkind();
  const { roles, active } = useSession();
  const own = new Set((state?.campaigns ?? []).filter(ownRun).map((c) => c.id));
  const runs = active ? roles.charity : [];
  const mine = new Set(runs.filter((id) => !own.has(id)));
  const { list, reload } = useHandoffs("");
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ h: HandoffView; code: string; url: string; qr: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [expected, setExpected] = useState<Record<string, number>>({});

  const used = new Set((list ?? []).map((h) => h.ref));
  const invoices = (state?.invoices ?? []).filter((i) => i.status === "paid" && mine.has(i.campaign) && !used.has(i.pda)).slice(0, 8);
  const shipments = (inkind?.shipments ?? []).filter((s) => s.status === "received" && mine.has(s.campaign) && !used.has(s.code)).slice(0, 8);
  const ours = (list ?? []).filter((h) => mine.has(h.campaign));

  async function make(refKind: "invoice" | "shipment", ref: string, def: number) {
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch("/api/lastmile", { method: "POST", body: JSON.stringify({ action: "create", refKind, ref, expected: expected[ref] ?? def }) }).then((x) => x.json());
      if (r.error) throw new Error(r.error);
      const url = `${location.origin}/confirm/${r.handoff.id}?c=${r.code}`;
      setMade({ h: r.handoff, code: r.code, url, qr: await QRCode.toDataURL(url, { margin: 1, width: 220 }) });
      reload();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card pad grid" style={{ gap: 10 }}>
      <h2 style={{ fontSize: 19 }}>Last mile: hand-off codes</h2>
      <div className="note">For goods that reach a distribution point, make a code and print its QR. Whoever receives them (or a field volunteer) scans it and confirms the count and condition, with their wallet or the code. Nothing personal is stored; each confirmation is a hash on Solana.</div>
      {active && runs.some((id) => own.has(id)) && <div className="note">Hand-off codes are signed by WhiteDon&apos;s test key, so they work for the sample campaigns only. For a campaign you run from your own wallet, a registered <Link className="x" href="/witness">delivery witness</Link> confirms that the goods arrived.</div>}
      {!active || !runs.length ? (
        <div className="note">Sign in with the wallet that runs a campaign to make hand-off codes.</div>
      ) : (
        <>
          {[...invoices.map((i) => ({ kind: "invoice" as const, ref: i.pda, label: `${i.description} · ${usd(i.amount)}`, campaign: i.campaign, def: 1 })),
            ...shipments.map((s) => ({ kind: "shipment" as const, ref: s.code, label: `${s.receivedQty ?? s.qty} × ${s.item} (in-kind ${s.code})`, campaign: s.campaign, def: Math.min(500, s.receivedQty ?? s.qty) }))].map((x) => (
            <div className="li" key={x.ref}>
              <div><b>{x.label}</b><div className="note">{campaignName(x.campaign)} · {x.kind === "invoice" ? "paid invoice" : "received at the depot"}</div></div>
              <div className="row" style={{ gap: 6 }}>
                <input className="input" style={{ width: 80 }} type="number" min={1} max={500} title="Expected recipients or confirmations" value={expected[x.ref] ?? x.def} onChange={(e) => setExpected({ ...expected, [x.ref]: Number(e.target.value) })} />
                <button className="btn sm" disabled={busy} onClick={() => make(x.kind, x.ref, x.def)}>Make code</button>
              </div>
            </div>
          ))}
          {!!mine.size && !invoices.length && !shipments.length && <div className="note">No paid invoices or received shipments without a code yet.</div>}
        </>
      )}
      {err && <div className="verdict hold">{err}</div>}
      {made && (
        <div className="verdict fair row wrap" style={{ gap: 14, alignItems: "center" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={made.qr} alt="QR code for the hand-off" width={150} height={150} style={{ borderRadius: 10, background: "#fff" }} />
          <div className="grid" style={{ gap: 4 }}>
            <b>{made.h.id} · code {made.code}</b>
            <span className="note">Shown once: print or save it now. The link: <a className="x" href={made.url} target="_blank" rel="noreferrer">{made.url}</a></span>
            {made.h.tx && <TxLink sig={made.h.tx} label="Code anchored on chain" />}
          </div>
        </div>
      )}
      {ours.map((h) => <HandoffRow key={h.id} h={h} />)}
    </section>
  );
}
