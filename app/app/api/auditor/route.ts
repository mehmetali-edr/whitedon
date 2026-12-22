// Runs the AI Auditor over every pending invoice it has not reviewed yet.
import { getState } from "@/lib/server";
import { auditInvoice } from "@/lib/auditor";
import { limited } from "@/lib/ratelimit";

export async function POST(req: Request) {
  const rl = limited(req, "auditor", 6, 60);
  if (rl) return rl;
  const state = await getState(0);
  // Pending invoices, and ones paid on the disaster fast path (audited afterwards).
  const todo = state.invoices.filter((i) => (i.status === "pending" || (i.status === "paid" && i.fast)) && !i.audited);
  const results = [];
  for (const inv of todo) {
    try {
      results.push({ invoice: inv.pda, note: await auditInvoice(inv, state) });
    } catch (e) {
      results.push({ invoice: inv.pda, error: (e as Error).message });
    }
  }
  return Response.json({ reviewed: results.length, results, mode: process.env.ANTHROPIC_API_KEY ? "claude" : "rules" });
}
