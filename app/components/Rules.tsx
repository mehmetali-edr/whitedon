"use client";
// v6 rules on a campaign: the "new rules" / "legacy rules" badge, the independent signer's details
// from the registry, supplier names on invoices, and delivery confirmations by verified witnesses.
import Link from "next/link";
import { explorer, short, type CampaignView, type InvoiceView, type Registry } from "@/lib/chain";
import { RegChip } from "./Registry";
import { Glyph } from "./Glyph";

export function RulesBadge({ c, light }: { c: CampaignView; light?: boolean }) {
  if (!c.rules)
    return (
      <span className="chip" title="Made before the new rules: signers and payees are not checked against the registry. Payouts still need the signer threshold and the AI Auditor.">
        Legacy rules
      </span>
    );
  return (
    <span className={`chip ${c.rules.accepted ? "ok" : "warn"}`} style={light ? { background: "#e6f6ea" } : undefined}
      title="Every payout needs the independent signer's approval, and the program pays only suppliers verified in the registry, never the charity or a signer.">
      <Glyph name="shieldCheck" size={13} /> New rules{c.rules.accepted ? "" : " · independent seat not accepted yet"}
    </span>
  );
}

/** Who controls the vault, under the new rules. */
export function IndependentPanel({ c, reg }: { c: CampaignView; reg?: Registry }) {
  if (!c.rules) return null;
  const ind = reg?.independents.find((i) => i.wallet === c.rules!.independent);
  return (
    <div className="verdict fair" style={{ display: "grid", gap: 6 }}>
      <b>Independent signer: required on every payout</b>
      {ind ? (
        <div>
          {ind.name} · {ind.title}{ind.firm ? `, ${ind.firm}` : ""} · licence {ind.licence} <RegChip e={ind} />
        </div>
      ) : (
        <div>Not found in the registry.</div>
      )}
      <div className="note">
        Wallet <a className="x mono" href={explorer("address", c.rules.independent)} target="_blank" rel="noreferrer">{short(c.rules.independent)}</a>
        {ind && <> · <a className="x" href={explorer("address", ind.pda)} target="_blank" rel="noreferrer">registry entry on chain ↗</a></>}
        {" · "}<a className="x" href={explorer("address", c.rules.pda)} target="_blank" rel="noreferrer">campaign rules ↗</a>
        {" · "}{c.rules.accepted ? "accepted the seat in their own wallet" : "has not accepted the seat yet, so nothing can be paid"}
      </div>
      <div className="note">
        The program pays only a supplier verified by the desk (<Link className="x" href="/registry">registry</Link>), never the charity or one of its signers. The independent
        seat cannot be voted out by the other signers.
      </div>
    </div>
  );
}

/** "Supplier: Anadolu Tekstil A.S. · VKN …" for an invoice's payee. */
export function PayeeLabel({ payee, reg }: { payee: string; reg?: Registry }) {
  const s = reg?.suppliers.find((x) => x.wallet === payee);
  if (!s) return <>supplier <span className="mono">{short(payee)}</span></>;
  return (
    <>
      supplier <b>{s.legalName}</b> · VKN {s.vkn}{s.sandbox ? " (sandbox)" : s.active ? " ✓" : " (revoked)"}
    </>
  );
}

/** Delivery confirmations of a paid invoice by desk-verified witnesses. */
export function Deliveries({ inv, reg }: { inv: InvoiceView; reg?: Registry }) {
  if (!inv.deliveries?.length) return null;
  return (
    <div className="note" style={{ marginTop: 4 }}>
      {inv.deliveries.map((d) => {
        const w = reg?.witnesses.find((x) => x.wallet === d.witness);
        return (
          <div key={d.pda}>
            <span className="chip ok"><Glyph name="box" size={13} /> Independently confirmed</span> {d.count} {d.condition === "ok" ? "received in good condition" : d.condition} by{" "}
            {w ? `${w.title}, ${w.institution}${w.sandbox ? " (sandbox)" : ""}` : short(d.witness)} · photo sha256 <span className="mono">{d.photo.slice(0, 12)}…</span> ·{" "}
            <a className="x" href={explorer("address", d.pda)} target="_blank" rel="noreferrer">on chain ↗</a>
          </div>
        );
      })}
    </div>
  );
}
