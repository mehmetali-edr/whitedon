"use client";
// "Trust, with receipts": one test gift's whole path on a single card, read from the chain: the lead
// sample campaign's newest invoice that was paid and that a witness confirmed. The invoice and the
// photo are files this site hosts, and the visitor can hash them and compare with Solana.
import { useQuiet } from "@/lib/quiet";
import Link from "next/link";
import { cleanName, explorer, fundOf, isUsdc, short, usd, type CampaignView, type ChainState } from "@/lib/chain";
import { LEAD_ID, metaById } from "@/lib/catalog";
import { ASNAF, ELIGIBILITY_NOTE, asnafLong, asnafOf } from "@/lib/zakat";
import { deliveryPhoto, invoiceFile, SAMPLE_PHOTO } from "@/lib/samples";
import { FingerprintCheck } from "./Fingerprint";
import { Glyph, type GlyphName } from "./Glyph";
import { photoCounts, repeatNote } from "@/lib/photoRepeat";

type Step = { icon: GlyphName; label: string; main: string; sub: string; href?: string; file?: { href: string; label: string; hash: string; photo?: boolean } };

const COND = { ok: "in good condition", partial: "partly", damaged: "damaged" } as const;

export function pickReceipt(state: ChainState | null, campaign = LEAD_ID, quiet?: Set<string>) {
  const camp = state?.campaigns.find((c) => c.id === campaign);
  if (!state || !camp?.rules) return null;
  const inv = state.invoices.filter((i) => i.campaign === campaign && i.status === "paid" && i.deliveries?.length).sort((a, b) => b.time - a.time)[0];
  if (!inv) return null;
  const reg = state.registry;
  // the last gift before the invoice: its trail runs straight into this payment
  // a zakat gift if there is one (kind 1 on chain), otherwise the last gift
  const before = state.donations.filter((d) => d.campaign === campaign && d.time <= inv.time && !quiet?.has(d.pda)).sort((a, b) => b.time - a.time);
  const gift = before.find((d) => d.kindId === 1) ?? before[0];
  const zakat = gift?.kindId === 1;
  const meta = metaById(campaign);
  const asnaf = meta ? asnafOf(meta) : [];
  const supplier = reg?.suppliers.find((s) => s.wallet === inv.payee);
  const ind = reg?.independents.find((x) => x.wallet === camp.rules!.independent);
  const del = inv.deliveries![0];
  const wit = reg?.witnesses.find((w) => w.wallet === del.witness);
  const pdf = invoiceFile(inv), photo = deliveryPhoto(del.photo);
  // v8: the recipient's own "I received it" (wallet or one-time code), with the asnaf class
  const got = inv.receipts?.find((r) => r.confirmed && r.byCode); // only witness codes count
  const tagged = inv.asnaf ? ASNAF[inv.asnaf - 1] : undefined;
  const steps: Step[] = [
    { icon: "heart", label: zakat ? "Zakat given" : "Given", main: gift ? `${usd(gift.amount)} ${zakat ? "zakat" : "gift"}` : "A gift", sub: gift ? (zakat ? `niyyah recorded on Solana as zakat · test dollars from ${short(gift.donor)}` : `test dollars from ${short(gift.donor)}; a zakat gift is tagged as zakat and takes this same path`) : "held in the campaign vault", href: gift && explorer("address", gift.pda) },
    { icon: "receipt", label: "Invoice", main: `${usd(inv.amount)} to ${supplier ? cleanName(supplier.legalName) : short(inv.payee)}`, sub: `${inv.description} · file fingerprint ${inv.hash.slice(0, 10)}…${tagged ? ` · tagged for zakat: ${tagged.name}` : ""}`, href: explorer("address", inv.pda), file: pdf ? { href: pdf, label: "Open the invoice", hash: inv.hash } : undefined },
    { icon: "pen", label: "Approved by", main: ind ? cleanName(ind.name) : short(camp.rules.independent), sub: ind ? `${ind.title} · ${short(ind.wallet)}` : "independent signer", href: ind && explorer("address", ind.pda) },
    { icon: "box", label: "Reached", main: `${del.count} ${del.count === 1 ? "parcel" : "parcels"}`, sub: `Confirmed by ${wit ? cleanName(wit.title) : short(del.witness)} · ${COND[del.condition]} · photo fingerprint ${del.photo.slice(0, 10)}…${got ? ` · the recipient confirmed it ${got.byCode ? "with a one-time code" : "with their wallet"}${got.asnaf ? ` (${ASNAF[got.asnaf - 1]?.name})` : ""}` : ""}`, href: explorer("address", del.pda), file: photo ? { href: photo, label: "Open the photo", hash: del.photo, photo: true } : undefined },
  ];
  const photoNote = repeatNote(photoCounts(state.invoices.filter((i) => i.campaign === campaign)), del.photo);
  return { camp, paid: inv.amount, testRole: !!ind?.sandbox, steps, zakat, asnaf, photoNote, track: gift ? `/track/${gift.pda}` : "/track" };
}

/** Why the gift and the invoice differ: gifts are pooled. Every number comes from the campaign on chain. */
function PoolLine({ c, paid }: { c: CampaignView; paid: number }) {
  return (
    <p className="rp-pool">
      <b>Why don&apos;t the two amounts match?</b> Gifts are pooled in the campaign&apos;s vault: {usd(c.raised)} from {c.donationCount} test {c.donationCount === 1 ? "gift" : "gifts"}. The {usd(paid)} invoice
      was paid from that pool. After all payouts{fundOf(c).refunded ? " and refunds" : ""} so far, {usd(fundOf(c).vault)} stays in the vault{c.zakatRaised ? (fundOf(c).known ? `, of which ${usd(fundOf(c).zakat!)} is zakat` : " (how much of it is zakat is not known: the zakat ledger could not be read)") : ""}.
    </p>
  );
}

const COUNT = ["no", "one", "two", "three", "four", "five"];
function WhoSigns({ c, testRole }: { c: CampaignView; testRole: boolean }) {
  return (
    <div className="rp-who">
      <h3>Who signs?</h3>
      <ul>
        <li>The campaign names its signers, {COUNT[c.signers.length]} in this campaign. {COUNT[c.threshold][0].toUpperCase() + COUNT[c.threshold].slice(1)} must approve a payout, and all of them if the AI Auditor holds it.</li>
        <li>One must be an independent signer from the <Link className="x" href="/registry">registry</Link>, who has to approve every payout. Any signer can veto.</li>
        <li>The vault holds {isUsdc(c.mint) ? "Circle's USDC on Solana devnet: test money with no real value." : "tUSD, WhiteDon's own test dollar on Solana devnet. It has no real value."}</li>
      </ul>
      {testRole && <p className="note"><b>In this demo</b> all {COUNT[c.signers.length]} signers are test roles played by WhiteDon. No licensed accountant has joined yet.</p>}
    </div>
  );
}

export default function ReceiptPath({ state }: { state: ChainState | null }) {
  const quiet = useQuiet();
  const r = pickReceipt(state, undefined, quiet);
  const photo = r?.steps.find(s => s.file?.photo)?.file;
  return (
    <section className="card pad receipt-path" aria-label="One gift, with its receipts">
      <div className="row between wrap" style={{ gap: 8 }}>
        <h2 style={{ fontSize: 20 }}>{r?.zakat ? "Zakat delivery" : "Gift delivery"}</h2>
        <span className="note">Solana devnet · test roles</span>
      </div>
      {!r && <div className="note">{state ? "The sample run could not be read from Solana right now." : "Reading Solana…"}</div>}
      {r && (
        <div className="proof-body">
          <ol>
            {r.steps.map(s => (
              <li key={s.label}>
                <span><Glyph name={s.icon} size={18} /></span>
                <details>
                  <summary><span className="note">{s.label}</span><b>{s.main}</b></summary>
                  <p className="note">{s.sub}</p>
                  <div className="row wrap">
                    {s.file && <>
                      <a className="x note" href={s.file.href} target="_blank" rel="noreferrer">{s.file.label}</a>
                      <FingerprintCheck href={s.file.href} onChain={s.file.hash} />
                    </>}
                    {s.href && <a className="x note" href={s.href} target="_blank" rel="noreferrer">View on Solana ↗</a>}
                  </div>
                </details>
              </li>
            ))}
          </ol>
          {photo && <figure>
            <a href={photo.href} target="_blank" rel="noreferrer">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photo.href} alt={SAMPLE_PHOTO.caption} loading="lazy" />
            </a>
            <figcaption className="note">{r.photoNote ?? "Sample photo"}</figcaption>
          </figure>}
        </div>
      )}
      {r && r.asnaf.length > 0 && <p className="note"><b>Eligible groups</b> · {asnafLong(r.asnaf)}</p>}
      {r && (
        <details className="rp-more">
          <summary>Who signs, and why the amounts differ</summary>
          {r.asnaf.length > 0 && <p className="note">{ELIGIBILITY_NOTE}</p>}
          <PoolLine c={r.camp} paid={r.paid} />
          <WhoSigns c={r.camp} testRole={r.testRole} />
        </details>
      )}
      <div className="row wrap" style={{ gap: 10 }}>
        <Link className="btn ghost sm" href={r?.track ?? "/track"}>Track this gift</Link>
        <Link className="btn ghost sm" href="/sandbox#cheat">Test the safeguards</Link>
      </div>
    </section>
  );
}
