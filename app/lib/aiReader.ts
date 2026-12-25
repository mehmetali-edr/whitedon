// The AI invoice reader (Gemini, optional). It reads the invoice file itself, compares it with what
// the charity typed in, and explains anything suspicious in plain English. It only adds findings
// with reasons; it cannot approve or stop money. Without a key, or when the free tier is busy, the
// rule engine's result stands alone and the UI says "Rules".
import "server-only";
import { z } from "zod";
import { geminiJson } from "./gemini";
import { supplierByKey, type InvoiceMeta } from "./suppliers";

const Review = z.object({
  summary: z.string(),
  read: z.object({ supplier: z.string(), taxNumber: z.string(), invoiceNo: z.string(), date: z.string(), total: z.number(), items: z.string() }),
  mismatches: z.array(z.string()),
  concerns: z.array(z.object({ title: z.string(), why: z.string(), severity: z.enum(["low", "medium", "high"]) })),
});
export type AiReview = z.infer<typeof Review> & { model: string };

const SYSTEM = `You are an invoice reader for a charity vault on Solana. Donors' money is paid to a supplier only after
independent signers approve. You read the attached invoice and help those people: you never approve or reject.
Be factual and brief. Write in plain English for non-accountants. If a field is not on the document, use "" or 0.`;

export const aiReady = () => !!process.env.GEMINI_API_KEY;

export async function readInvoice(input: { mime: string; bytes: Buffer; typed: { description: string; amount: number; payee: string; registeredName?: string } & Partial<InvoiceMeta>; recent: string[]; ruleReasons: string[] }): Promise<{ status: "ran" | "busy" | "off"; review?: AiReview }> {
  if (!aiReady()) return { status: "off" };
  if (input.bytes.length > 7 * 1024 * 1024) return { status: "busy" };
  const sup = supplierByKey(input.typed.payee);
  const { registeredName, ...fields } = input.typed;
  const typed = { ...fields, supplierName: sup?.name ?? registeredName ?? "(not on the register)" };
  const prompt = `The charity typed these invoice fields: ${JSON.stringify(typed)}
Recent invoices for this campaign: ${JSON.stringify(input.recent.slice(0, 8))}
The rule engine already found: ${JSON.stringify(input.ruleReasons)}

1. Read the attached invoice: supplier, tax number, invoice number, date, total, items.
2. List every difference between the document and the typed fields (mismatches). Empty if they agree or the document is unreadable.
3. List concerns a careful signer should check, each with a plain-English reason: odd prices, vague items, a total that does not add up, signs of one purchase split into several invoices, a duplicate of a recent invoice, a supplier unrelated to the campaign. Do not repeat the rule engine's findings unless you add something.
4. A one or two sentence summary.`;
  const r = await geminiJson(SYSTEM, [{ inline_data: { mime_type: input.mime, data: input.bytes.toString("base64") } }, { text: prompt }], Review, 25_000);
  return r ? { status: "ran", review: { ...r, model: "gemini" } } : { status: "busy" };
}

/** Points and reasons from the AI reading, labelled as AI. */
export function aiFindings(review: AiReview) {
  const out: { points: number; reason: string }[] = [];
  if (review.mismatches.length) out.push({ points: 20, reason: "AI reader, document vs typed fields: " + review.mismatches.slice(0, 3).join(" ") });
  for (const c of review.concerns.slice(0, 4)) if (c.severity !== "low") out.push({ points: c.severity === "high" ? 15 : 8, reason: `AI reader: ${c.title}. ${c.why}` });
  return out;
}
