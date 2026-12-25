// Read-only: which new-rules campaigns would program v7 treat as real, and do any of them use sandbox entries?
// Usage: npx tsx --conditions=react-server --env-file=.env.local scripts/list-kinds.mts
import { getState } from "../lib/server";
const s = await getState(0), r = s.registry!;
for (const c of s.campaigns.filter((c) => c.rules)) {
  const ind = r.independents.find((i) => i.wallet === c.rules!.independent);
  const invs = s.invoices.filter((i) => i.campaign === c.id);
  const sup = invs.filter((i) => r.suppliers.find((x) => x.wallet === i.payee)?.sandbox).length;
  const wit = invs.flatMap((i) => i.deliveries ?? []).filter((d) => r.witnesses.find((x) => x.wallet === d.witness)?.sandbox).length;
  if (!ind?.sandbox || c.id < 1e9 || c.id >= 2e9) console.log(c.id, c.title, "|", ind?.sandbox ? "test" : "REAL", "| independent active:", ind?.active, "| sandbox suppliers:", sup, "| sandbox deliveries:", wit, "| pending:", invs.filter((i) => i.status === "pending").length);
}
console.log("sandbox boxes:", s.campaigns.filter((c) => c.rules && c.id >= 1e9 && c.id < 2e9).length);
process.exit(0);
