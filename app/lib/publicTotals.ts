// The one place that decides which campaigns count in public: the showcase list, nothing else.
// Demo replays, role-sandbox runs, signer checks, the archive and campaigns opened on /start are all
// on the same devnet program, but they never add to a total or show up in a public feed.
import { SHOWCASE_IDS } from "./catalog";
import type { ChainState } from "./chain";

export const isPublicId = (id: number) => SHOWCASE_IDS.includes(id);
export const publicOf = <T extends { campaign: number }>(rows: T[]) => rows.filter((r) => isPublicId(r.campaign));

type S = Pick<ChainState, "campaigns" | "donations" | "invoices">;
const sum = (xs: { amount: number }[]) => xs.reduce((a, x) => a + x.amount, 0);

export function publicTotals(state: S | null) {
  const campaigns = (state?.campaigns ?? []).filter((c) => isPublicId(c.id));
  const donations = publicOf(state?.donations ?? []);
  const invoices = publicOf(state?.invoices ?? []);
  const raised = campaigns.reduce((a, c) => a + c.raised, 0);
  const spent = campaigns.reduce((a, c) => a + c.spent, 0);
  const paid = invoices.filter((i) => i.status === "paid");
  const vetoed = invoices.filter((i) => i.status === "vetoed");
  return {
    campaigns, donations, invoices, paid, vetoed,
    raised, spent, vault: raised - spent,
    donors: new Set(donations.map((d) => d.donor)).size,
    zakat: sum(donations.filter((d) => d.kind === "zakat")),
    paidUsd: sum(paid),
    vetoedUsd: sum(vetoed),
    /** Waiting right now for every signer, because the Auditor held it. */
    heldNow: invoices.filter((i) => i.aiHeld && i.status === "pending" && !i.withdrawn).length,
    /** Everything the Auditor has ever held, whatever happened next. */
    flagged: invoices.filter((i) => i.aiHeld).length,
  };
}
