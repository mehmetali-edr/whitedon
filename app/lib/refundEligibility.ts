// What a donation receipt can take back after its campaign ended, by the program's own rule
// (programs/whitedon claim_refund and take_snapshot), so the screen never offers a refund the program
// would refuse. Pure and unit-tested; amounts in token base units (BigInt) like the program.
//
// claim_refund, v9:
// - only after the campaign is closed or past its deadline;
// - one claim per receipt (the Refund account can be created once);
// - zakat (kind 1) in a campaign that holds zakat is refused: ZakatHeldForReview. Unused zakat waits
//   for the charity's decision; WhiteDon adds no rule of its own about it;
// - the first claim (or the close) takes a snapshot: with zakat in the campaign the pool is what is
//   left of the general gifts, (raised - zakat raised) - (spent - zakat spent), capped by the vault,
//   and the base is the general gifts raised; without zakat, the pool is the vault and the base raised;
// - a gift's share is amount x pool / base (gifts after the snapshot cutoff come back in full),
//   never more than the vault holds now.
import { chainOf } from "./simGifts";
import type { CampaignView, DonationView } from "./chain";
import { U, unitsOf, zakatSpentUnits } from "./fundAccounting";

export type RefundStatus = "eligible" | "already_refunded" | "held_for_review" | "not_eligible" | "campaign_active" | "unknown";
export type Refund = { status: RefundStatus; amount: number | null; reason: string };

export const HELD_TEXT = "Unused zakat stays held; releasing it is not built yet.";

type C = Pick<CampaignView, "id" | "raised" | "spent" | "zakatRaised" | "zakatSpent" | "zakatLedger" | "donationCount" | "ext" | "sim">;
type D = Pick<DonationView, "amount" | "index" | "kindId" | "refund">;

const big = (usd: number) => BigInt(unitsOf(usd));
const ZERO = BigInt(0);
const dollars = (u: bigint) => Number(u) / U;

/**
 * vaultNow: the vault's token balance if the caller read it; otherwise raised - spent - refunded.
 */
export function refundStatus(c0: C, d: D, now = Date.now() / 1000, vaultNow?: number): Refund {
  // the chain's own figures: the refund snapshot and the vault count the simulated gifts too (lib/simGifts)
  const c = chainOf(c0);
  const e = c.ext;
  const ended = !!e && (e.closed || (e.deadline > 0 && now >= e.deadline));
  if (!e || !ended) return { status: "campaign_active", amount: null, reason: "The campaign is still running: there is nothing to take back." };
  if (d.refund) return { status: "already_refunded", amount: d.refund.amount, reason: "This gift was already taken back." };
  if (d.kindId === 1 && c.zakatRaised > 0) return { status: "held_for_review", amount: null, reason: HELD_TEXT };
  const vault = vaultNow !== undefined ? big(vaultNow) : (() => { const v = big(c.raised) - big(c.spent) - big(e.refunded); return v > ZERO ? v : ZERO; })();
  let pool: bigint, base: bigint, cutoff: number;
  if (e.snapshot) {
    pool = big(e.refundPool); base = big(e.refundBase); cutoff = e.refundCutoff;
  } else {
    // what take_snapshot would set on the first claim
    cutoff = c.donationCount;
    if (c.zakatRaised > 0) {
      const zs = zakatSpentUnits(c);
      if (zs === null) return { status: "unknown", amount: null, reason: "The campaign's zakat ledger could not be read, so the refund pool is not known yet." };
      const general = big(c.raised) - big(c.zakatRaised) - (big(c.spent) - BigInt(zs));
      pool = general < ZERO ? ZERO : general < vault ? general : vault;
      base = big(c.raised) - big(c.zakatRaised);
    } else {
      pool = vault; base = big(c.raised);
    }
  }
  const amt = big(d.amount);
  const share = d.index >= cutoff || base === ZERO ? amt : (amt * pool) / base;
  const amount = share < vault ? share : vault;
  if (amount <= ZERO) return { status: "not_eligible", amount: 0, reason: "Nothing is left for this gift: the general gifts were spent or already returned." };
  return { status: "eligible", amount: dollars(amount), reason: "Your share of what is left of the general gifts." };
}
