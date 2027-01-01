// The one place that decides which campaigns count in public: the showcase list, nothing else.
// Demo replays, role-sandbox runs, signer checks, the archive and campaigns opened on /start are all
// on the same devnet program, but they never add to a total or show up in a public feed.
import { SHOWCASE_IDS } from "./catalog";
import type { ChainState } from "./chain";
import { fundTotals } from "./fundAccounting";

export const isPublicId = (id: number) => SHOWCASE_IDS.includes(id);
export const publicOf = <T extends { campaign: number }>(rows: T[]) => rows.filter((r) => isPublicId(r.campaign));

type S = Pick<ChainState, "campaigns" | "donations" | "invoices">;
const sum = (xs: { amount: number }[]) => xs.reduce((a, x) => a + x.amount, 0);

export function publicTotals(state: S | null) {
  const campaigns = (state?.campaigns ?? []).filter((c) => isPublicId(c.id));
  const donations = publicOf(state?.donations ?? []);
  const invoices = publicOf(state?.invoices ?? []);
  // one fund calculation for every screen (lib/fundAccounting), summed in cents
  const f = campaigns.map((c) => fundTotals(c, donations));
  const add = (g: (t: (typeof f)[number]) => number) => f.reduce((a, t) => a + Math.round(g(t) * 100), 0) / 100;
  const raised = add((t) => t.raised);
  /** the settlement partner's simulated test gifts: in the vaults, never in raised or donors (lib/simGifts) */
  const simulated = add((t) => t.simulated);
  const spent = add((t) => t.spent);
  const refunded = add((t) => t.refunded);
  const zakatKnown = f.every((t) => t.ledger === "known");
  const paid = invoices.filter((i) => i.status === "paid");
  const vetoed = invoices.filter((i) => i.status === "vetoed");
  return {
    campaigns, donations, invoices, paid, vetoed,
    raised, spent, refunded, simulated,
    /** what the vaults hold now: raised + simulated - spent - refunded */
    vault: add((t) => t.vault),
    /** zakat paid out (the campaigns' zakat ledgers); null when a ledger could not be read */
    zakatSpent: zakatKnown ? add((t) => t.zakat.spent ?? 0) : null,
    zakatLeft: zakatKnown ? add((t) => t.zakat.left ?? 0) : null,
    /** a campaign whose figures do not add up, shown for review */
    mismatch: f.some((t) => t.mismatch),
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
