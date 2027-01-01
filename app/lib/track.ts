// "Track your donation": one timeline from a donation to the suppliers its campaign paid.
// Input is either the donation transaction signature or the donation receipt account (PDA).
// Everything comes from Solana itself (campaign vault, invoices, signer approvals, payouts),
// plus the anchored evidence records (photos, invoice files) from lib/evidence.
import "server-only";
import { PublicKey } from "@solana/web3.js";
import { CHAIN, cleanName, requiredApprovals, short, type DonationView } from "./chain";
import { fundTotals, giftUses } from "./fundAccounting";
import { seatLabel } from "./ownCampaign";
import { campaignName, metaById, SIGNER_ROLES } from "./catalog";
import { deliveryPhoto, invoiceFile } from "./samples";
import { KIND_LABEL } from "./faith";
import { conn, getState } from "./server";
import { PARTNER_LABEL } from "./settlement/model";
import { listEvidence } from "./evidence";
import { listOrders } from "./orders";
import { listHandoffs } from "./lastmile";
import { ASNAF, ELIGIBILITY_NOTE, asnafLong, asnafOf } from "./zakat";

export type Step = {
  kind: "donation" | "vault" | "invoice" | "photo" | "approved" | "released" | "vetoed" | "held" | "waiting" | "lastmile" | "delivery";
  title: string;
  detail?: string;
  who?: string;
  /** Transaction signature for this step. */
  tx?: string;
  /** Account to open in the explorer when the step spans several transactions. */
  addr?: string;
  at?: number;
  tone?: "ok" | "warn" | "bad";
  /** A file this site hosts, to hash and compare. */
  file?: { href: string; label: string; hash: string };
};
export type Track = {
  ref: string;
  donor: string;
  parts: { campaign: number; title: string; slug: string; vault: string; amount: number; kind: string; fund: "zakat" | "general"; used: number | null; left: number | null; estimateNote?: string; receipt: string; steps: Step[]; card?: boolean; quiet?: boolean; privateLink?: boolean }[];
};

const usd = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const signerName = (k: string) => {
  const i = CHAIN.signers.indexOf(k);
  return i >= 0 ? SIGNER_ROLES[i].toLowerCase() : short(k);
};

export const isSignature = (s: string) => /^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(s);
export const isAddress = (s: string) => {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s)) return false;
  try {
    new PublicKey(s);
    return true;
  } catch {
    return false;
  }
};

/** First transaction that touched the donation receipt = the donation itself. */
async function donationSig(pda: string) {
  try {
    const sigs = await conn.getSignaturesForAddress(new PublicKey(pda), { limit: 10 });
    return sigs.at(-1)?.signature;
  } catch {
    return undefined;
  }
}

export async function track(ref: string): Promise<Track | null> {
  const state = await getState();
  // card payments (test) that the settlement partner put into a vault: kept out of every total, but followed here
  const cards = state.simDonations ?? [];
  const cardSet = new Set(cards.map((d) => d.pda));
  const all = [...state.donations, ...cards];
  const reg = state.registry;
  const supplierName = (k: string) => {
    const s = reg?.suppliers.find((x) => x.wallet === k);
    return s ? `${cleanName(s.legalName)}, ${short(k)}` : `supplier ${short(k)}`;
  };
  let found: DonationView[] = [];
  let sig: string | undefined;
  if (isSignature(ref)) {
    const tx = await conn.getTransaction(ref, { maxSupportedTransactionVersion: 0, commitment: "confirmed" }).catch(() => null);
    if (!tx) return null;
    const keys = new Set(tx.transaction.message.getAccountKeys().staticAccountKeys.map((k) => k.toBase58()));
    found = all.filter((d) => keys.has(d.pda));
    sig = ref;
  } else if (isAddress(ref)) {
    found = all.filter((d) => d.pda === ref);
    if (found.length) sig = await donationSig(ref);
  }
  if (!found.length) return null;
  const evidence = await listEvidence().catch(() => []);
  const orders = Object.values(await listOrders().catch(() => ({})));
  const handoffs = await listHandoffs().catch(() => []);

  const parts: Track["parts"] = [];
  for (const d of found) {
    const c = state.campaigns.find((x) => x.id === d.campaign);
    const meta = metaById(d.campaign);
    if (!c) continue;
    const kind = KIND_LABEL[d.kindId]?.en ?? "Gift";
    const f = fundTotals(c, state.donations);
    const use = giftUses({ campaigns: [c], donations: state.donations.filter((x) => x.campaign === c.id), invoices: state.invoices.filter((i) => i.campaign === c.id) }).find((u) => u.d.pda === d.pda);
    const card = cardSet.has(d.pda);
    const isZakat = d.kindId === 1 && (card || c.zakatRaised > 0);
    const money = (n: number | null) => (n === null ? "not known (the zakat ledger could not be read)" : usd(n));
    const steps: Step[] = [
      { kind: "donation", title: card ? `Card payment (test): ${usd(d.amount)} of ${d.kindId === 1 ? "zakat" : "sadaqah"} put into the vault` : `${kind} of ${usd(d.amount)} donated`, detail: card ? "Someone paid by card or Aani in test mode. Once the payment was confirmed, the settlement partner sent the amount here with test tokens. Who paid is not on Solana, and this is not counted as a donor or in the campaign's gift totals." : d.kindId === 1 && meta && asnafOf(meta).length ? `Zakat, with the niyyah recorded on chain. Asnaf: ${asnafLong(asnafOf(meta))}. ${ELIGIBILITY_NOTE}` : undefined, who: card ? PARTNER_LABEL : d.donor, tx: sig, addr: sig ? undefined : d.pda, at: d.time, tone: "ok" },
      {
        kind: "vault",
        title: "Held in the campaign vault on Solana",
        detail: `Vault now holds ${usd(f.vault)} of ${usd(c.raised)} given${f.refunded ? ` (${usd(f.refunded)} refunded)` : ""}; ${usd(c.spent)} paid to suppliers.${c.zakatRaised > 0 ? ` Kept apart by the program: zakat ${usd(f.zakat.raised)} given, ${money(f.zakat.spent)} spent (the zakat ledger); other gifts ${usd(f.general.raised)} given, ${money(f.general.spent)} spent.` : ""} Only the program can move it, and only after the signers approve an audited invoice.`,
        addr: c.vault,
        at: d.time,
      },
    ];
    // Money in a vault is pooled within its fund: invoices from the gift onwards may be paid partly with it.
    // Zakat only pays invoices tagged for zakat recipients, so a zakat gift's trail shows only those.
    const invs = state.invoices.filter((i) => i.campaign === c.id && i.time >= d.time - 60 && (!isZakat || !!i.asnaf)).sort((a, b) => a.time - b.time);
    const SHOW = 8;
    if (invs.length > SHOW)
      steps.push({ kind: "invoice", title: `${invs.length - SHOW} earlier invoices of this campaign`, detail: `${invs.slice(0, -SHOW).filter((i) => i.status === "paid").length} paid, ${invs.slice(0, -SHOW).filter((i) => i.status === "vetoed").length} vetoed. All are on the open ledger.`, addr: c.pda });
    for (const inv of invs.slice(-SHOW)) {
      const n = inv.description;
      const ev = evidence.filter((e) => e.invoice === inv.pda && !e.withdrawn);
      const file = ev.find((e) => e.kind === "invoice");
      const po = orders.find((o) => o.invoice === inv.pda);
      if (po)
        steps.push({
          kind: "invoice",
          title: `Purchase order ${po.id} placed before buying (${po.date}), confirmed by the supplier${po.confirm?.by === "code" ? " with a one-time code" : ""}`,
          detail: `${po.line.qty} × ${po.line.item} @ ${usd(po.line.unitPrice)} · order hash ${po.hash.slice(0, 12)}… signed by the charity`,
          tx: po.anchorTx,
          at: Math.floor(po.createdAt / 1000),
          tone: "ok",
        });
      steps.push({
        kind: "invoice",
        title: `Invoice: ${n} (${usd(inv.amount)} to ${supplierName(inv.payee)})`,
        detail: `sha256 ${(file?.sha256 ?? inv.hash).slice(0, 16)}… on chain${inv.audited ? ` · AI Auditor risk ${inv.aiScore}/100` : " · waiting for the AI Auditor"}${inv.note?.reasons?.length && inv.aiHeld ? ` · ${inv.note.reasons[0]}` : ""}`,
        addr: inv.pda,
        tx: file?.anchorTx ?? undefined,
        file: invoiceFile(inv) ? { href: invoiceFile(inv)!, label: "Open the sample invoice", hash: inv.hash } : undefined,
        at: inv.time,
        tone: inv.aiHeld ? "warn" : "ok",
      });
      if (inv.aiHeld) steps.push({ kind: "held", title: "Held by the AI Auditor: every signer must approve", detail: inv.note?.verdict, addr: inv.pda, at: inv.time, tone: "warn" });
      const photosBefore = ev.filter((e) => e.kind === "delivery" && e.stage !== "after");
      for (const p of photosBefore) steps.push({ kind: "photo", title: "Delivery photo", detail: `sha256 ${p.sha256.slice(0, 16)}… · signed by ${p.signerLabel ?? "the charity"}`, tx: p.anchorTx ?? undefined, at: p.at / 1000, tone: "ok" });
      if (inv.approvals.length)
        steps.push({
          kind: "approved",
          title: inv.approvals.length >= requiredApprovals(c, inv) ? `${inv.approvals.length} signatures (${requiredApprovals(c, inv)} needed)` : `${inv.approvals.length} of ${requiredApprovals(c, inv)} signatures`,
          who: inv.approvals.map((i) => {
            const ind = c.rules && c.signers[i] === c.rules.independent ? reg?.independents.find((x) => x.wallet === c.rules!.independent) : undefined;
            return ind ? `${cleanName(ind.name)}, the independent signer` : seatLabel(c, i).toLowerCase();
          }).join(" and "),
          addr: inv.pda,
          tone: "ok",
        });
      if (inv.status === "paid") steps.push({ kind: "released", title: `${usd(inv.amount)} paid straight to ${supplierName(inv.payee)}`, detail: "The program sent it from the vault to the supplier's wallet, not to the charity." + (inv.asnaf ? ` Tagged for zakat: ${ASNAF[inv.asnaf - 1]?.name} (${ASNAF[inv.asnaf - 1]?.en}), so the campaign's zakat could pay it; untagged invoices may only use the other gifts.` : ""), addr: inv.payee, tone: "ok" });
      if (inv.status === "vetoed")
        steps.push({ kind: "vetoed", title: "Vetoed: the money stays in the vault", who: inv.vetoedBy ? (inv.vetoedBy === c.rules?.independent ? cleanName(reg?.independents.find((x) => x.wallet === inv.vetoedBy)?.name ?? "the independent signer") : signerName(inv.vetoedBy)) : undefined, addr: inv.pda, tone: "bad" });
      for (const p of ev.filter((e) => e.kind === "delivery" && e.stage === "after"))
        steps.push({ kind: "photo", title: "Photo of the goods delivered, after payment", detail: `sha256 ${p.sha256.slice(0, 16)}… · signed by ${p.signerLabel ?? "the charity"}`, tx: p.anchorTx ?? undefined, at: p.at / 1000, tone: "ok" });
      for (const del of [...(inv.deliveries ?? [])].sort((a, b) => a.at - b.at)) {
        const w = reg?.witnesses.find((x) => x.wallet === del.witness);
        steps.push({
          kind: "delivery",
          title: `Goods received: ${del.count} ${del.condition === "ok" ? "in good condition" : del.condition === "partial" ? "received in part" : "arrived damaged"}`,
          detail: `Confirmed in the witness' own wallet, with the photo's sha256 ${del.photo.slice(0, 16)}… on chain.${w?.sandbox ? " A test witness: this is a sample run." : ""}`,
          who: w ? `${cleanName(w.title)}, ${w.institution}` : `witness ${short(del.witness)}`,
          file: deliveryPhoto(del.photo) ? { href: deliveryPhoto(del.photo)!, label: "Open the sample photo", hash: del.photo } : undefined,
          addr: del.pda,
          at: del.at,
          tone: del.condition === "ok" ? "ok" : "warn",
        });
      }
      for (const r of [...(inv.receipts ?? [])].filter((x) => x.confirmed).sort((a, b) => a.at - b.at))
        steps.push({
          kind: "delivery",
          title: "The recipient confirmed: “I received it”",
          detail: `${r.byCode ? "With a one-time code from the witness: only the code's fingerprint is on chain, no name and no wallet" : "Claimed by a wallet, not counted: any wallet can send this, so only a code from a registered witness counts as a confirmation"}${r.asnaf ? `. Class of recipient: ${ASNAF[r.asnaf - 1]?.name} (${ASNAF[r.asnaf - 1]?.en}), as the charity assessed it` : ""}. ${r.asnaf ? ELIGIBILITY_NOTE : ""}`.trim(),
          addr: r.pda,
          at: r.at,
          tone: "ok",
        });
      for (const h of handoffs.filter((x) => x.ref === inv.pda)) {
        const got = h.confirmations.reduce((a, x) => a + x.count, 0);
        const bad = h.confirmations.filter((x) => x.condition !== "ok").length;
        const last = h.confirmations[h.confirmations.length - 1];
        steps.push({ kind: "lastmile", title: got >= h.expected ? `Received at the distribution point: ${got} of ${h.expected} confirmed` : `At the distribution point: ${got} of ${h.expected} confirmed so far`, detail: `Confirmed by recipients or volunteers with a one-time code or their wallet (${h.id}). No personal data is kept.${bad ? ` ${bad} reported damage or missing items.` : ""}`, tx: last?.tx ?? h.tx ?? undefined, at: (last?.at ?? h.createdAt) / 1000, tone: bad ? "warn" : got >= h.expected ? "ok" : undefined });
      }
    }
    // a trail that ended with the goods handed over is complete
    if (!invs.some((i) => i.status === "pending") && steps.at(-1)?.kind !== "delivery")
      steps.push({ kind: "waiting", title: "Waiting for the next invoice", detail: "What is left in the vault waits for the next audited invoice and the signers' approval." });
    parts.push({
      campaign: c.id,
      title: campaignName(c.id),
      slug: meta?.slug ?? "",
      vault: c.vault,
      amount: d.amount,
      kind,
      fund: use?.fund ?? (d.kindId === 1 ? "zakat" : "general"),
      used: use?.used ?? null,
      left: use?.left ?? null,
      ...(use?.reason ? { estimateNote: use.reason } : {}),
      receipt: d.pda,
      ...(card ? { card: true } : {}),
      steps,
    });
  }
  return { ref, donor: found[0].donor, parts };
}
