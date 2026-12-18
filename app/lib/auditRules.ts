// Invoice rules that look across invoices: splitting, duplicate billing, a reused invoice
// number, the invoice date and the tax number. Pure (no server code), so they are unit-tested
// (tests/unit.test.mts). Each finding has points and a plain-English reason; the Auditor adds
// them to its price check. They only flag; the signers decide.
import { supplierByKey, validEttn, validVkn, type InvoiceMeta } from "./suppliers";

export type RuleInvoice = { pda: string; campaign: number; payee: string; amount: number; description: string; time: number; status: string; withdrawn?: unknown };
export type Finding = { id: string; points: number; reason: string };

/** Invoices above this need a closer look; several just under it from one supplier look like a split. */
export const REVIEW_LIMIT = 5000;
const DAY = 86400;

const itemOf = (desc: string) => desc.match(/[×x]\s*(.+?)\s*@/i)?.[1]?.trim().toLowerCase() ?? desc.trim().toLowerCase();
const live = (o: RuleInvoice) => o.status !== "vetoed" && !o.withdrawn;

export function crossChecks(inv: RuleInvoice, others: RuleInvoice[], metas: Record<string, InvoiceMeta> = {}, now = Date.now() / 1000): Finding[] {
  const out: Finding[] = [];
  const rest = others.filter((o) => o.pda !== inv.pda && live(o));
  const meta = metas[inv.pda];

  // Splitting: same supplier, same campaign, within 14 days, each under the review limit (but at
  // least half of it), together above it.
  const near = rest.filter((o) => o.campaign === inv.campaign && o.payee === inv.payee && Math.abs(o.time - inv.time) <= 14 * DAY);
  const group = [inv.amount, ...near.map((o) => o.amount)].filter((t) => t < REVIEW_LIMIT && t >= REVIEW_LIMIT * 0.5);
  if (inv.amount < REVIEW_LIMIT && inv.amount >= REVIEW_LIMIT * 0.5 && group.length >= 2) {
    const sum = group.reduce((a, b) => a + b, 0);
    if (sum > REVIEW_LIMIT)
      out.push({ id: "split", points: 25, reason: `${group.length} invoices from this supplier within 14 days, each under the $${REVIEW_LIMIT.toLocaleString("en-US")} review limit, together $${sum.toLocaleString("en-US")}. This can be one purchase split to stay under the limit.` });
  }

  // Duplicate billing: same supplier, same item and same total for this campaign.
  const dup = rest.find((o) => o.campaign === inv.campaign && o.payee === inv.payee && Math.abs(o.amount - inv.amount) < 0.01 && itemOf(o.description) === itemOf(inv.description));
  if (dup) {
    const otherNo = metas[dup.pda]?.invoiceNo;
    out.push({ id: "duplicate", points: 35, reason: `Same supplier, item and total as an earlier invoice for this campaign${otherNo && meta?.invoiceNo && otherNo !== meta.invoiceNo ? `, under a different number (${otherNo})` : ""}. It may be billed twice.` });
  }

  if (meta) {
    // Reused invoice number from the same supplier (any campaign): an old receipt sent again.
    if (meta.invoiceNo) {
      const reused = rest.find((o) => metas[o.pda]?.invoiceNo === meta.invoiceNo && (o.payee === inv.payee || (meta.vkn && metas[o.pda]?.vkn === meta.vkn)));
      if (reused) out.push({ id: "invoice-no", points: 40, reason: `Invoice number ${meta.invoiceNo} from this supplier was already used (campaign #${reused.campaign}).` });
    } else out.push({ id: "invoice-no", points: 10, reason: "No invoice number given." });

    if (meta.ettn) {
      if (!validEttn(meta.ettn)) out.push({ id: "ettn", points: 20, reason: "The e-invoice ETTN is not in the right format (a 36-character UUID)." });
      else if (rest.some((o) => metas[o.pda]?.ettn?.toLowerCase() === meta.ettn!.toLowerCase())) out.push({ id: "ettn", points: 45, reason: `e-invoice ETTN ${meta.ettn} was already used for another invoice.` });
    }

    // Tax number: check digit, and that it is the registered supplier's.
    if (meta.vkn) {
      const sup = supplierByKey(inv.payee);
      if (!validVkn(meta.vkn)) out.push({ id: "vkn", points: 30, reason: "The supplier's tax number has a wrong check digit." });
      else if (sup && sup.vkn !== meta.vkn) out.push({ id: "vkn", points: 30, reason: `The tax number does not match the registered supplier (${sup.name}).` });
    }

    const d = Date.parse(meta.date) / 1000;
    if (meta.date && !isNaN(d)) {
      if (d > now + DAY) out.push({ id: "date", points: 30, reason: "The invoice date is in the future." });
      else if (now - d > 90 * DAY) out.push({ id: "date", points: 10, reason: "The invoice is older than 90 days." });
    }
  }
  return out;
}
