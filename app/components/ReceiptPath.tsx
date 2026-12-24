"use client";
// "Trust, with receipts": one gift's whole path on a single card, read from the chain.
// It uses the newest paid invoice on the new rules that a witness confirmed. Those runs come
// from the role sandbox today, so the card says so; with none on chain it shows a labelled example.
import Link from "next/link";
import { explorer, short, usd, type ChainState } from "@/lib/chain";
import { Glyph, type GlyphName } from "./Glyph";

type Step = { icon: GlyphName; label: string; main: string; sub: string; href?: string };

const COND = { ok: "in good condition", partial: "partly", damaged: "damaged" } as const;

export function pickReceipt(state: ChainState | null) {
  if (!state) return null;
  const byId = new Map(state.campaigns.map((c) => [c.id, c]));
  const inv = [...state.invoices]
    .filter((i) => i.status === "paid" && i.deliveries?.length && byId.get(i.campaign)?.rules)
    .sort((a, b) => b.time - a.time)[0];
  if (!inv) return null;
  const camp = byId.get(inv.campaign)!;
  const reg = state.registry;
  const gift = state.donations.filter((d) => d.campaign === inv.campaign).sort((a, b) => a.time - b.time)[0];
  const supplier = reg?.suppliers.find((s) => s.wallet === inv.payee);
  const ind = reg?.independents.find((x) => x.wallet === camp.rules!.independent);
  const del = inv.deliveries![0];
  const wit = reg?.witnesses.find((w) => w.wallet === del.witness);
  const sandbox = !!(supplier?.sandbox || ind?.sandbox || wit?.sandbox);
  const steps: Step[] = [
    { icon: "heart", label: "Gift", main: gift ? `${usd(gift.amount)} donated` : "A donation", sub: gift ? `from ${short(gift.donor)}, held in the campaign vault` : "held in the campaign vault", href: gift && explorer("address", gift.pda) },
    { icon: "receipt", label: "Invoice", main: `${usd(inv.amount)} to ${supplier?.legalName ?? short(inv.payee)}`, sub: `${inv.description} · file fingerprint ${inv.hash.slice(0, 10)}…`, href: explorer("address", inv.pda) },
    { icon: "pen", label: "Approved by", main: ind ? ind.name : short(camp.rules!.independent), sub: ind ? `${ind.title}, ${ind.firm}` : "independent signer", href: ind && explorer("address", ind.pda) },
    { icon: "box", label: "Received by", main: wit ? wit.title : short(del.witness), sub: `${del.count} ${COND[del.condition]} · photo fingerprint ${del.photo.slice(0, 10)}…`, href: explorer("address", del.pda) },
  ];
  return { steps, sandbox, track: gift ? `/track/${gift.pda}` : "/track" };
}

const EXAMPLE: Step[] = [
  { icon: "heart", label: "Gift", main: "$120 donated", sub: "held in the campaign vault" },
  { icon: "receipt", label: "Invoice", main: "$108 to a registered supplier", sub: "6 × Hygiene kit · file fingerprint on Solana" },
  { icon: "pen", label: "Approved by", main: "An independent accountant", sub: "licensed, listed in the registry" },
  { icon: "box", label: "Received by", main: "A village headman", sub: "6 in good condition · photo fingerprint" },
];

export default function ReceiptPath({ state }: { state: ChainState | null }) {
  const r = pickReceipt(state);
  const steps = r?.steps ?? EXAMPLE;
  return (
    <section className="card pad receipt-path" aria-label="One gift, with its receipts">
      <div className="row between wrap" style={{ gap: 8 }}>
        <h2 style={{ fontSize: 20 }}>One gift, with its receipts</h2>
        <span className="chip">{r ? (r.sandbox ? "Real run on Solana devnet · sandbox test roles" : "Real run on Solana devnet") : "Example"}</span>
      </div>
      <ol className="rp-steps">
        {steps.map((s) => (
          <li key={s.label}>
            <span className="rp-ico"><Glyph name={s.icon} size={18} /></span>
            <span className="rp-label">{s.label}</span>
            <b>{s.main}</b>
            <span className="note">{s.sub}</span>
            {s.href && <a className="x note" href={s.href} target="_blank" rel="noreferrer">on Solana ↗</a>}
          </li>
        ))}
      </ol>
      <div className="row wrap" style={{ gap: 10 }}>
        <Link className="btn ghost sm" href={r?.track ?? "/track"}>Follow this gift step by step</Link>
        <Link className="btn ghost sm" href="/sandbox#cheat">Try to cheat it</Link>
      </div>
    </section>
  );
}
