// AI Auditor agent. Reads a pending invoice, compares it with fair-market
// prices and the campaign's history, and writes a verdict on chain with its
// own key: a 0-100 risk score and, when risky, a HOLD (every signer must then
// approve). The Auditor can never approve or move funds.
//
// Two modes: Claude (when ANTHROPIC_API_KEY is set) and deterministic rules.
// Rules always run; Claude refines the verdict and writes the explanation.
import { chainOf } from "./simGifts";
import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { PublicKey, Transaction } from "@solana/web3.js";
import prices from "./prices.json";
import { metaById } from "./catalog";
import { geminiJson, hasGemini } from "./gemini";
import { cleanName, usd, type AuditNote, type CampaignView, type ChainState, type InvoiceView } from "./chain";
import { keys, programAs, saveAuditNote, sendTx } from "./server";
import { crossChecks, orderChecks, type Finding, type MatchOrder } from "./auditRules";
import { listEvidence } from "./evidence";
import { isCharityId } from "./openRules";
import { ownRun } from "./ownCampaign";
import { listOrders } from "./orders";
import { buildPoints, checkPrice } from "./priceIndex";
import { disasterFeed } from "./disasters";
import { normItem, pricePoints, type PriceCheck } from "./priceRules";
import { unitOf, type Order } from "./orderTypes";
import type { InvoiceMeta } from "./suppliers";
import { listMetas, saveMeta } from "./invoiceMeta";
import { aiFindings, readInvoice } from "./aiReader";

export const HOLD_AT = 60;

type Parsed = { qty: number; item: string; unit: number } | null;
export function parseLine(desc: string): Parsed {
  const m = desc.match(/^\s*([\d,.]+)\s*[×x]\s*(.+?)\s*@\s*\$?([\d,.]+)/i);
  if (!m) return null;
  return { qty: Number(m[1].replace(/,/g, "")), item: m[2], unit: Number(m[3].replace(/,/g, "")) };
}
function priceFor(item: string) {
  return prices.items.find((p) => new RegExp(p.match, "i").test(item));
}

/** Deterministic checks. Cheap, explainable, always on. */
/** Price-index check for an invoice line (unit from its purchase order, else the catalogue). */
export function invoicePrice(inv: InvoiceView, state: ChainState, orders: Order[]): PriceCheck | null {
  const line = parseLine(inv.description);
  if (!line) return null;
  const po = orders.find((o) => o.invoice === inv.pda);
  return checkPrice(buildPoints(state, orders), line.item, po?.line.unit ?? unitOf(normItem(line.item)), line.unit, inv.campaign, inv.time * 1000);
}

export function ruleAudit(inv: InvoiceView, c: CampaignView, state: ChainState, metas: Record<string, InvoiceMeta> = {}, orders: MatchOrder[] = [], price: PriceCheck | null = null, more: Finding[] = []) {
  const reasons: string[] = [];
  let score = 5;
  const line = parseLine(inv.description);
  const ref = line ? priceFor(line.item) : undefined;

  if (!line) {
    score += 25;
    reasons.push("Line item is not itemised (quantity × item @ unit price), so it cannot be priced.");
  } else {
    const math = Math.abs(line.qty * line.unit - inv.amount);
    if (math > 1) {
      score += 30;
      reasons.push(`Total ${usd(inv.amount)} does not match ${line.qty} × ${usd(line.unit, 2)} = ${usd(line.qty * line.unit)}.`);
    }
    if (!ref) {
      score += 15;
      reasons.push(`No reference price for "${line.item}"; a human should check it.`);
    } else {
      const ratio = line.unit / ref.max;
      if (ratio > 1.25) {
        score += Math.min(65, Math.round((ratio - 1) * 120));
        reasons.push(
          `Unit price ${usd(line.unit, 2)} is ${Math.round((ratio - 1) * 100)}% above the fair range for ${ref.name} (${usd(ref.min, 2)}–${usd(ref.max, 2)}).`
        );
      } else if (ratio > 1.05) {
        score += 15;
        reasons.push(`Unit price ${usd(line.unit, 2)} is slightly above the usual ${usd(ref.min, 2)}–${usd(ref.max, 2)} for ${ref.name}.`);
      } else {
        reasons.push(`Unit price ${usd(line.unit, 2)} is inside the sample reference range for ${ref.name} (${usd(ref.min, 2)}–${usd(ref.max, 2)}). That range is demo data, not a market check.`);
      }
    }
  }

  // what the vault can pay: the chain's figures (simulated test gifts are in it too, lib/simGifts)
  const available = chainOf(c).raised - c.spent;
  if (inv.amount > available) {
    score += 10;
    reasons.push(`Invoice exceeds the vault balance (${usd(available)}).`);
  } else if (inv.amount > 0.4 * c.raised) {
    score += 10;
    reasons.push(`Invoice would use ${Math.round((inv.amount / c.raised) * 100)}% of everything raised.`);
  }

  // The platform's own price index (pre-disaster baseline in a surge): > 20% flag, > 50% hold.
  const priceFinding = price && price.level !== "unknown" ? { id: "price-index", points: pricePoints(price), reason: `Price index: ${price.reason}` } : null;

  // Splitting, duplicate billing, reused invoice number / ETTN, tax number and date.
  const cross = crossChecks(inv, state.invoices, metas, inv.time + 60);
  // Purchase-order matching (invoices entered through the form, which carry details).
  // Orders are not available yet for campaigns run from the charity's own wallet, so a missing one is no finding there.
  if (metas[inv.pda] && !ownRun(c)) cross.push(...orderChecks(inv, metas[inv.pda], orders));
  cross.push(...more);
  if (priceFinding) cross.push(priceFinding);
  for (const f of cross) {
    score += f.points;
    reasons.push(f.reason);
  }
  const twin = !cross.some((f) => f.id === "duplicate") && state.invoices.find(
    (o) => o.pda !== inv.pda && o.campaign === inv.campaign && o.status !== "vetoed" && !o.withdrawn &&
      o.description.toLowerCase() === inv.description.toLowerCase()
  );
  if (twin) {
    score += 25;
    reasons.push("An identical line item was already submitted for this campaign.");
  }

  score = Math.max(0, Math.min(100, score));
  // Hard findings (each enough for a hold on its own) are always shown, whoever writes the verdict.
  const hard = cross.filter((f) => f.points >= 60).map((f) => f.reason);
  return { score, hold: score >= HOLD_AT, reasons, line, ref, hard };
}

const Verdict = z.object({
  risk_score: z.number().int().min(0).max(100),
  hold: z.boolean(),
  verdict: z.string().describe("One sentence a donor can read, e.g. 'Tent price is 41% above market; hold for every signer.'"),
  reasons: z.array(z.string()).describe("2-4 short, concrete findings with numbers."),
});

const SYSTEM = `You are WhiteDon's AI Auditor. A charity campaign has submitted a supplier invoice to be paid from donor funds on Solana.
Judge whether the invoice looks fairly priced and legitimate. You see deterministic rule findings, a fair-market price range, and the campaign's history.
Score risk 0-100. Set hold=true when the price is clearly inflated, the math is wrong, it duplicates an earlier invoice, or it is otherwise suspicious; a hold means every signer, not just the threshold, must approve.
You cannot approve or pay; humans decide. Be concise, factual, and use dollar figures. Never invent facts that are not in the input.`;

async function claudeAudit(inv: InvoiceView, c: CampaignView, state: ChainState, rules: ReturnType<typeof ruleAudit>) {

  const meta = metaById(c.id);
  const history = state.invoices
    .filter((o) => o.campaign === c.id && o.pda !== inv.pda)
    .slice(0, 10)
    .map((o) => `- ${o.description} = ${usd(o.amount)} (${o.status})`)
    .join("\n");
  const input = `Campaign: ${c.title} (${meta?.location ?? ""}), raised ${usd(c.raised)}, spent ${usd(c.spent)}.
Invoice: "${inv.description}" total ${usd(inv.amount)}, payee ${inv.payee}.
Fair price reference: ${rules.ref ? `${rules.ref.name} ${usd(rules.ref.min, 2)}-${usd(rules.ref.max, 2)} per unit` : "none on file"}.
Rule findings (score ${rules.score}): ${rules.reasons.join(" ")}
Earlier invoices in this campaign:
${history || "(none)"}`;

  if (hasGemini()) return geminiJson(SYSTEM, input, Verdict);
  const res = await new Anthropic().messages.parse({
    model: "claude-opus-5-5",
    max_tokens: 4000,
    output_config: { effort: "low", format: zodOutputFormat(Verdict) },
    system: SYSTEM,
    messages: [{ role: "user", content: input }],
  });
  if (res.stop_reason === "refusal" || !res.parsed_output) return null;
  return res.parsed_output;
}

/** An organization's own campaign: true while the file behind the invoice's hash has not been handed in. */
export const fileMissing = async (inv: InvoiceView) => isCharityId(inv.campaign) && !(await listEvidence()).some((e) => e.invoice === inv.pda && e.kind === "invoice");

/** Runs the Auditor on one invoice and writes the verdict on chain. */
export async function auditInvoice(inv: InvoiceView, state: ChainState, doc?: { mime: string; bytes: Buffer }): Promise<AuditNote> {
  const c = state.campaigns.find((x) => x.id === inv.campaign);
  if (!c) throw new Error("campaign not found");
  const metas = await listMetas().catch(() => ({}) as Awaited<ReturnType<typeof listMetas>>);
  await disasterFeed().catch(() => null); // registers pre-disaster baselines for regions a live disaster reaches
  const orders = Object.values(await listOrders().catch(() => ({})));
  // The name the on-chain registry holds for the payee, so the reader does not call a registered supplier unknown.
  const entry = state.registry?.suppliers.find((s) => s.wallet === inv.payee && s.active);
  const registeredName = entry && cleanName(entry.legalName);
  const missing: Finding[] = !doc && (await fileMissing(inv)) ? [{ id: "no-file", points: 60, reason: "The invoice file was never shown to the AI Auditor: only its fingerprint is on Solana." }] : [];
  const rules = ruleAudit(inv, c, state, metas, orders, invoicePrice(inv, state, orders), missing);
  // The AI reader reads the invoice file itself (Gemini, when a key is set), in parallel with the verdict.
  const recent = state.invoices.filter((o) => o.campaign === c.id && o.pda !== inv.pda).slice(0, 8).map((o) => `${o.description} = ${usd(o.amount)} (${o.status})`);
  const reading = doc
    ? readInvoice({ ...doc, typed: { description: inv.description, amount: inv.amount, payee: inv.payee, registeredName, ...metas[inv.pda] }, recent, ruleReasons: rules.reasons }).catch(() => ({ status: "busy" as const, review: undefined }))
    : null;
  let note: AuditNote = {
    score: rules.score,
    hold: rules.hold,
    verdict: rules.hold
      ? rules.hard[0]
        ? `${rules.hard[0]}${/Held until/.test(rules.hard[0]) ? "" : " Held until every signer approves."}`
        : rules.ref && rules.line && rules.line.unit > rules.ref.max
        ? `${rules.ref.name} is priced ${Math.round((rules.line.unit / rules.ref.max - 1) * 100)}% above market. Held until every signer approves.`
        : "This invoice needs a closer look. Held until every signer approves."
      : rules.ref
        ? "No rule found a problem. The price was compared only with sample reference data, so the signers still check it. Normal signer threshold applies."
        : "No rule found a problem, but there is no price data to compare with. The signers check the price. Normal signer threshold applies.",
    reasons: rules.reasons,
    mode: "rules",
    at: Date.now(),
  };

  if (process.env.ANTHROPIC_API_KEY || hasGemini()) {
    try {
      const v = await claudeAudit(inv, c, state, rules);
      if (v) {
        // The model may raise the score but never drops a hard rule hold.
        const hold = v.hold || rules.hold;
        note = { score: Math.max(v.risk_score, rules.score, hold ? HOLD_AT : 0), hold, verdict: v.verdict, reasons: [...rules.hard.filter((r) => !v.reasons.includes(r)), ...v.reasons], mode: hasGemini() ? "gemini" : "claude", at: Date.now() };
      }
    } catch (e) {
      console.warn("[auditor] Claude unavailable, using rules:", (e as Error).message);
    }
  }

  if (reading) {
    const ai = await reading;
    await saveMeta(inv.pda, { ...(metas[inv.pda] ?? { invoiceNo: "", vkn: "", date: "" }), ai: ai.review, aiStatus: ai.status }).catch(() => {});
    if (ai.review) {
      const extra = aiFindings(ai.review);
      const score = Math.min(100, note.score + extra.reduce((s, f) => s + f.points, 0));
      const hold = note.hold || score >= HOLD_AT;
      note = { ...note, score, hold, reasons: [...note.reasons, ...extra.map((f) => f.reason)], reader: "ai", readerSummary: ai.review.summary };
    } else note = { ...note, reader: ai.status === "off" ? "off" : "busy" };
  }

  // Program v7 never lifts a hold, so the note must not say otherwise.
  if (inv.aiHeld && !note.hold) note = { ...note, hold: true, reasons: [...note.reasons, "An earlier audit put this invoice on hold, and a hold stays."] };

  const auditor = keys.auditor;
  const org = keys.org;
  const ix = await programAs(auditor)
    .methods.audit(note.score, note.hold)
    .accounts({ auditor: auditor.publicKey, campaign: new PublicKey(c.pda), invoice: new PublicKey(inv.pda) })
    .instruction();
  note.tx = await sendTx(new Transaction().add(ix), [org, auditor]);
  await saveAuditNote(inv.pda, note);
  return note;
}
