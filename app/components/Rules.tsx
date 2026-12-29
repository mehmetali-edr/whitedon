"use client";
// v6 rules on a campaign: the "new rules" / "legacy rules" badge, the independent signer's details
// from the registry, supplier names on invoices, and delivery confirmations by verified witnesses.
import { useState } from "react";
import Link from "next/link";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { programError } from "@/lib/errors";
import { refreshChain } from "@/lib/useChain";
import { acceptSeat } from "@/lib/v6";
import { cleanName, explorer, short, type CampaignView, type InvoiceView, type Registry } from "@/lib/chain";
import { RegChip } from "./Registry";
import { PhotoProof } from "./Fingerprint";
import { Glyph } from "./Glyph";
import { repeatNote } from "@/lib/photoRepeat";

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
          {cleanName(ind.name)} · {ind.title}{!ind.sandbox && <>{ind.firm ? `, ${ind.firm}` : ""} · licence {ind.licence}</>} <RegChip e={ind} />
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
      {!c.rules.accepted && <AcceptSeat c={c} />}
      <div className="note">
        {ind?.sandbox && <>This is a test role: {c.id >= 1e9 && c.id < 2e9 ? "the key was made in a visitor's browser" : c.id >= 3e9 ? "WhiteDon holds this key itself, apart from the web server" : "the sandbox registrar verified it, not the desk"}, and no real accountant is involved. In a real campaign it is an outside professional the desk checks. </>}
        The program pays only a supplier listed as active in the <Link className="x" href="/registry">registry</Link>, never the charity or one of its signers. The independent
        seat cannot be voted out by the other signers.
      </div>
    </div>
  );
}

/** Shown only to the independent signer's own wallet, until it accepts. */
function AcceptSeat({ c }: { c: CampaignView }) {
  const { connection } = useConnection();
  const wallet = useWallet();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  if (wallet.publicKey?.toBase58() !== c.rules!.independent) return null;
  return (
    <div className="grid" style={{ gap: 6 }}>
      <div>This campaign named your wallet as its independent signer. Accept only if you know the organization and agree to check every payout.</div>
      <button className="btn sm" style={{ justifySelf: "start" }} disabled={busy} onClick={async () => {
        setBusy(true);
        setErr("");
        try {
          await acceptSeat(connection, wallet, c);
          await refreshChain();
        } catch (e) {
          setErr(programError(e));
        } finally {
          setBusy(false);
        }
      }}>{busy ? "Waiting for your wallet…" : "Accept the seat (sign)"}</button>
      {err && <div className="verdict hold">{err}</div>}
    </div>
  );
}

/** The registry name of an invoice's payee. */
export function PayeeLabel({ payee, reg }: { payee: string; reg?: Registry }) {
  const s = reg?.suppliers.find((x) => x.wallet === payee);
  if (!s) return <>supplier <span className="mono">{short(payee)}</span></>;
  return (
    <>
      <b>{cleanName(s.legalName)}</b> <span className="mono">{short(s.wallet)}</span>{s.sandbox ? " · test entry" : <> · VKN {s.vkn}{s.active ? " ✓" : " (revoked)"}</>}
    </>
  );
}

/** Delivery confirmations of a paid invoice by registered witnesses. */
export function Deliveries({ inv, reg, photos }: { inv: InvoiceView; reg?: Registry; photos?: Map<string, number> }) {
  if (!inv.deliveries?.length) return null;
  return (
    <div className="note" style={{ marginTop: 4 }}>
      {inv.deliveries.map((d) => {
        const w = reg?.witnesses.find((x) => x.wallet === d.witness);
        return (
          <div key={d.pda}>
            <span className="chip ok"><Glyph name="box" size={13} /> {w?.sandbox ? "Confirmed by a test witness" : "Independently confirmed"}</span> {d.count} {d.condition === "ok" ? "received in good condition" : d.condition} by{" "}
            {w ? `${cleanName(w.title)}, ${w.institution}` : short(d.witness)} · photo sha256 <span className="mono">{d.photo.slice(0, 12)}…</span> ·{" "}
            <a className="x" href={explorer("address", d.pda)} target="_blank" rel="noreferrer">on chain ↗</a>
            {repeatNote(photos, d.photo) && <span className="chip warn" style={{ marginLeft: 6 }}>{repeatNote(photos, d.photo)}</span>}
            <PhotoProof sha256={d.photo} />
          </div>
        );
      })}
    </div>
  );
}
