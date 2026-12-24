// "Track your donation": one timeline from a donation to the suppliers its campaign paid.
// Input is either the donation transaction signature or the donation receipt account (PDA).
// Everything comes from Solana itself (campaign vault, invoices, signer approvals, payouts),
// plus the anchored evidence records (photos, invoice files) from lib/evidence.
import "server-only";
import { PublicKey } from "@solana/web3.js";
import { CHAIN, requiredApprovals, short, type DonationView } from "./chain";
import { metaById, SIGNER_ROLES } from "./catalog";
import { KIND_LABEL } from "./faith";
import { conn, getState } from "./server";
import { listEvidence } from "./evidence";
import { listOrders } from "./orders";
import { listHandoffs } from "./lastmile";

export type Step = {
  kind: "donation" | "vault" | "invoice" | "photo" | "approved" | "released" | "vetoed" | "held" | "waiting" | "lastmile";
  title: string;
  detail?: string;
  who?: string;
  /** Transaction signature for this step. */
  tx?: string;
  /** Account to open in the explorer when the step spans several transactions. */
  addr?: string;
  at?: number;
  tone?: "ok" | "warn" | "bad";
};
export type Track = {
  ref: string;
  donor: string;
  parts: { campaign: number; title: string; slug: string; vault: string; amount: number; kind: string; share: number; receipt: string; steps: Step[] }[];
};

const usd = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const signerName = (k: string) => {
  const i = CHAIN.signers.indexOf(k);
  return i >= 0 ? SIGNER_ROLES[i].toLowerCase() : short(k);
};
const supplierName = (k: string) => {
  const i = CHAIN.suppliers.indexOf(k);
  return i >= 0 ? `supplier ${i + 1} (${short(k)})` : short(k);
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
  let found: DonationView[] = [];
  let sig: string | undefined;
  if (isSignature(ref)) {
    const tx = await conn.getTransaction(ref, { maxSupportedTransactionVersion: 0, commitment: "confirmed" }).catch(() => null);
    if (!tx) return null;
    const keys = new Set(tx.transaction.message.getAccountKeys().staticAccountKeys.map((k) => k.toBase58()));
    found = state.donations.filter((d) => keys.has(d.pda));
    sig = ref;
  } else if (isAddress(ref)) {
    found = state.donations.filter((d) => d.pda === ref);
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
    const steps: Step[] = [
      { kind: "donation", title: `${kind} of ${usd(d.amount)} sent from your wallet`, who: d.donor, tx: sig, addr: sig ? undefined : d.pda, at: d.time, tone: "ok" },
      {
        kind: "vault",
        title: "Held in the campaign vault on Solana",
        detail: `Vault now holds ${usd(c.raised - c.spent)} of ${usd(c.raised)} given; ${usd(c.spent)} paid to suppliers. Only the program can move it, and only after the signers approve an audited invoice.`,
        addr: c.vault,
        at: d.time,
      },
    ];
    // Money in a vault is pooled: every invoice from the gift onwards is paid partly with it.
    const invs = state.invoices.filter((i) => i.campaign === c.id && i.time >= d.time - 60).sort((a, b) => a.time - b.time);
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
          who: inv.approvals.map((i) => SIGNER_ROLES[i]?.toLowerCase() ?? `signer ${i + 1}`).join(", "),
          addr: inv.pda,
          tone: "ok",
        });
      if (inv.status === "paid") steps.push({ kind: "released", title: `${usd(inv.amount)} paid straight to ${supplierName(inv.payee)}`, detail: "The program sent it from the vault to the supplier's wallet, not to the charity.", addr: inv.payee, tone: "ok" });
      if (inv.status === "vetoed")
        steps.push({ kind: "vetoed", title: "Vetoed: the money stays in the vault", who: inv.vetoedBy ? signerName(inv.vetoedBy) : undefined, addr: inv.pda, tone: "bad" });
      for (const p of ev.filter((e) => e.kind === "delivery" && e.stage === "after"))
        steps.push({ kind: "photo", title: "Photo of the goods delivered, after payment", detail: `sha256 ${p.sha256.slice(0, 16)}… · signed by ${p.signerLabel ?? "the charity"}`, tx: p.anchorTx ?? undefined, at: p.at / 1000, tone: "ok" });
      for (const h of handoffs.filter((x) => x.ref === inv.pda)) {
        const got = h.confirmations.reduce((a, x) => a + x.count, 0);
        const bad = h.confirmations.filter((x) => x.condition !== "ok").length;
        const last = h.confirmations[h.confirmations.length - 1];
        steps.push({ kind: "lastmile", title: got >= h.expected ? `Received at the distribution point: ${got} of ${h.expected} confirmed` : `At the distribution point: ${got} of ${h.expected} confirmed so far`, detail: `Confirmed by recipients or volunteers with a one-time code or their wallet (${h.id}). No personal data is kept.${bad ? ` ${bad} reported damage or missing items.` : ""}`, tx: last?.tx ?? h.tx ?? undefined, at: (last?.at ?? h.createdAt) / 1000, tone: bad ? "warn" : got >= h.expected ? "ok" : undefined });
      }
    }
    if (!invs.some((i) => i.status === "pending"))
      steps.push({ kind: "waiting", title: "Waiting for the next invoice", detail: "What is left in the vault waits for the next audited invoice and the signers' approval." });
    parts.push({
      campaign: c.id,
      title: meta?.title ?? c.title,
      slug: meta?.slug ?? String(c.id),
      vault: c.vault,
      amount: d.amount,
      kind,
      share: c.raised > 0 ? d.amount / c.raised : 0,
      receipt: d.pda,
      steps,
    });
  }
  return { ref, donor: found[0].donor, parts };
}
