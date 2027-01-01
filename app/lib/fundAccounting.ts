// Fund accounting, the one place every screen gets its money figures from (pure, unit-tested).
//
// The program keeps zakat and the other gifts of a campaign apart (programs/whitedon zakat_rule):
// - an untagged invoice is paid from the other (general) gifts only;
// - an asnaf-tagged invoice spends zakat first, then general gifts, and the zakat part is added to
//   the campaign's zakat ledger (ZakatLedger.zakat_spent).
// So the VERIFIED figures are per fund and per campaign: zakat raised, zakat spent (the ledger),
// general raised, general spent (spent - zakat spent), refunded, and what is left of each.
//
// Nothing on chain says which donation paid which invoice. What one gift "paid for" is an ESTIMATE:
// each payout is shared among the gifts of the fund it drew from that were already in the vault
// when it was paid, in proportion to what each still held. A later gift never takes a share of an
// earlier payout, and new gifts never change the shares of payouts already made. When the zakat
// ledger cannot be read, zakat figures are unknown (null), never a made-up zero.
import { chainOf } from "./simGifts";
import type { CampaignView, DonationView, InvoiceView } from "./chain";

/** token base units per dollar (both tUSD and USDC have 6 decimals) */
export const U = 1_000_000;
export const unitsOf = (usd: number) => Math.round((Number(usd) || 0) * U);
export const usdOfUnits = (u: number) => u / U;

export type Fund = "zakat" | "general";
/** A donation's fund: zakat (kind 1) or the other gifts (general and the other faith gifts). */
export const fundOfDonation = (d: Pick<DonationView, "kindId">): Fund => (d.kindId === 1 ? "zakat" : "general");

type C = Pick<CampaignView, "id" | "raised" | "spent" | "zakatRaised" | "zakatSpent" | "zakatLedger" | "ext" | "sim">;

/** Zakat paid out so far, in base units: 0 when the campaign never held zakat or has no ledger
 *  account (a tagged payout cannot happen without one); null when the ledger could not be read. */
export function zakatSpentUnits(c: C): number | null {
  if (!(c.zakatRaised > 0)) return 0;
  if (typeof c.zakatSpent === "number") return unitsOf(c.zakatSpent);
  if (c.zakatLedger === "none") return 0;
  return null;
}

const isEnded = (c: C, now: number) => !!c.ext && (c.ext.closed || (c.ext.deadline > 0 && now >= c.ext.deadline));

export type FundTotals = {
  /** dollars; null = unknown (the zakat ledger could not be read) */
  zakat: { raised: number; spent: number | null; refunded: number; left: number | null };
  general: { raised: number; spent: number | null; refunded: number; left: number | null };
  /** raised: the real givers' gifts only; simulated: the settlement partner's test gifts (lib/simGifts) */
  raised: number; spent: number; refunded: number; simulated: number;
  /** what the vault holds now: raised + simulated - spent - refunded (the chain's own figures) */
  vault: number;
  /** "known": the zakat figures are read from the ledger (or there is no zakat) */
  ledger: "known" | "unknown";
  ended: boolean;
  /** closed or past its deadline with zakat left: held for the charity's review, never refunded by formula */
  zakatHeld: number | null;
  /** the chain figures do not add up (e.g. more paid out than raised): shown for review, not hidden */
  mismatch: boolean;
};

/**
 * Verified per-fund totals of one campaign. `donations` (optional) lets refunds of zakat gifts made
 * before program v9 be counted against zakat; without them every refund counts against the general
 * gifts, which is the v9 rule (zakat is never refunded by formula).
 */
export function fundTotals(c0: C, donations: Pick<DonationView, "campaign" | "kindId" | "refund">[] = [], now = Date.now() / 1000): FundTotals {
  // the vault and what is left are the chain's figures (simulated gifts are in the vault); raised is shown without them
  const c = chainOf(c0);
  const simU = unitsOf(c0.sim?.raised ?? 0), simZ = unitsOf(c0.sim?.zakat ?? 0);
  const raised = unitsOf(c.raised), spent = unitsOf(c.spent), zRaised = unitsOf(c.zakatRaised);
  const refunded = unitsOf(c.ext?.refunded ?? 0);
  const zRefunded = Math.min(refunded, donations.filter((d) => d.campaign === c.id && d.kindId === 1 && d.refund).reduce((t, d) => t + unitsOf(d.refund!.amount), 0));
  const gRefunded = refunded - zRefunded;
  const zSpent = zakatSpentUnits(c);
  const gRaised = raised - zRaised;
  const gSpent = zSpent === null ? null : spent - zSpent;
  const zLeft = zSpent === null ? null : zRaised - zSpent - zRefunded;
  const gLeft = gSpent === null ? null : gRaised - gSpent - gRefunded;
  const vaultRaw = raised - spent - refunded;
  const ended = isEnded(c, now);
  const mismatch = vaultRaw < 0 || (zLeft !== null && zLeft < 0) || (gLeft !== null && gLeft < 0);
  const d = (u: number | null) => (u === null ? null : usdOfUnits(Math.max(0, u)));
  return {
    zakat: { raised: usdOfUnits(zRaised - simZ), spent: d(zSpent), refunded: usdOfUnits(zRefunded), left: d(zLeft) },
    general: { raised: usdOfUnits(gRaised - (simU - simZ)), spent: d(gSpent), refunded: usdOfUnits(gRefunded), left: d(gLeft) },
    raised: usdOfUnits(raised - simU), spent: usdOfUnits(spent), refunded: usdOfUnits(refunded), simulated: usdOfUnits(simU),
    vault: usdOfUnits(Math.max(0, vaultRaw)),
    ledger: zSpent === null ? "unknown" : "known",
    ended,
    zakatHeld: !ended ? 0 : zLeft === null ? null : usdOfUnits(Math.max(0, zLeft)),
    mismatch,
  };
}

/** When a paid invoice left the vault, as near as the chain tells: the last approval, the fast-path
 *  payment, or (older records) the time the invoice was posted. */
export const paidAt = (i: Pick<InvoiceView, "time" | "fast" | "approvedBy">) =>
  Math.max(i.time, i.fast?.at ?? 0, ...(i.approvedBy ?? []).map((a) => a.at));

/** Share `amount` among `weights` in proportion, in whole units; the remainder goes by largest
 *  fraction (ties to the later entry), so the parts always add up to `amount`. */
export function shareOut(amount: number, weights: number[]): number[] {
  const total = weights.reduce((a, b) => a + Math.max(0, b), 0);
  if (amount <= 0 || total <= 0) return weights.map(() => 0);
  const A = BigInt(Math.round(amount)), T = BigInt(Math.round(total));
  const raw = weights.map((w) => BigInt(Math.round(Math.max(0, w))) * A);
  const parts = raw.map((r) => r / T);
  let rest = Number(A - parts.reduce((a, b) => a + b, BigInt(0)));
  const order = raw.map((r, i) => ({ i, f: r % T })).sort((a, b) => (a.f === b.f ? b.i - a.i : a.f > b.f ? -1 : 1));
  for (const o of order) { if (rest <= 0) break; if (weights[o.i] > 0) { parts[o.i] += BigInt(1); rest--; } }
  return parts.map(Number);
}

export type GiftPart = { inv: InvoiceView; part: number };
export type GiftUse = {
  d: DonationView;
  fund: Fund;
  /** estimated part of each paid invoice (dollars); null = cannot be estimated */
  paid: GiftPart[] | null;
  used: number | null;
  refunded: number;
  /** what of this gift is still in the vault (dollars); null = unknown */
  left: number | null;
  /** estimated part of each vetoed invoice this gift would have paid (it stayed in the vault) */
  blocked: GiftPart[];
  /** why the estimate is missing, when it is */
  reason?: string;
};

type S = { campaigns: CampaignView[]; donations: DonationView[]; invoices: InvoiceView[] };

/**
 * Replays one campaign: gifts in, payouts out, by time. Each payout draws from the fund the program
 * would use (tagged: zakat first, then general; untagged: general only) and is shared among the gifts
 * of that fund already in the vault, by what each still held. The replayed zakat total must equal the
 * zakat ledger, and the general total spent - zakat spent: otherwise that fund's estimate is dropped.
 */
function replay(c: CampaignView, ds: DonationView[], invs: InvoiceView[]) {
  const left = new Map<string, number>(); // what each gift still holds, base units
  const parts = new Map<string, GiftPart[]>();
  const blocked = new Map<string, GiftPart[]>();
  const fundOfD = new Map(ds.map((d) => [d.pda, fundOfDonation(d)]));
  type Ev = { t: number; o: number; d?: DonationView; inv?: InvoiceView };
  const evs: Ev[] = [
    ...ds.map((d): Ev => ({ t: d.time, o: 0, d })),
    ...invs.filter((i) => i.status === "paid").map((inv): Ev => ({ t: paidAt(inv), o: 1, inv })),
    ...invs.filter((i) => i.status === "vetoed").map((inv): Ev => ({ t: inv.time, o: 2, inv })),
  ].sort((a, b) => a.t - b.t || a.o - b.o || (a.d && b.d ? a.d.index - b.d.index : 0));
  const drawn = { zakat: 0, general: 0 };
  let short = { zakat: false, general: false };
  const pool = (f: Fund) => ds.filter((d) => fundOfD.get(d.pda) === f && left.has(d.pda));
  const take = (f: Fund, amount: number, inv: InvoiceView, into: Map<string, GiftPart[]>, deduct: boolean) => {
    const gifts = pool(f);
    const avail = gifts.reduce((t, d) => t + left.get(d.pda)!, 0);
    const amt = Math.min(amount, avail);
    if (deduct && amt < amount) short = { ...short, [f]: true };
    const ps = shareOut(amt, gifts.map((d) => left.get(d.pda)!));
    gifts.forEach((d, k) => {
      if (!ps[k]) return;
      if (deduct) left.set(d.pda, left.get(d.pda)! - ps[k]);
      into.set(d.pda, [...(into.get(d.pda) ?? []), { inv, part: usdOfUnits(ps[k]) }]);
    });
    return amt;
  };
  for (const e of evs) {
    if (e.d) { left.set(e.d.pda, unitsOf(e.d.amount)); continue; }
    const inv = e.inv!;
    const amount = unitsOf(inv.amount);
    const tagged = !!inv.asnaf && c.zakatRaised > 0;
    const zakatAvail = pool("zakat").reduce((t, d) => t + left.get(d.pda)!, 0);
    const fromZakat = tagged ? Math.min(amount, zakatAvail) : 0;
    const deduct = e.o === 1;
    const into = deduct ? parts : blocked;
    const z = fromZakat ? take("zakat", fromZakat, inv, into, deduct) : 0;
    const g = amount - fromZakat ? take("general", amount - fromZakat, inv, into, deduct) : 0;
    if (deduct) { drawn.zakat += z; drawn.general += g; }
  }
  return { left, parts, blocked, drawn, short };
}

/** What each gift (of `wallet`, or every gift when no wallet is given) paid for, by fund. */
export function giftUses(state: S, wallet?: string): GiftUse[] {
  const mine = state.donations.filter((d) => !wallet || d.donor === wallet);
  const out: GiftUse[] = [];
  for (const id of [...new Set(mine.map((d) => d.campaign))]) {
    const c = state.campaigns.find((x) => x.id === id);
    const ds = state.donations.filter((d) => d.campaign === id);
    const invs = state.invoices.filter((i) => i.campaign === id);
    const zs = c ? zakatSpentUnits(c) : null;
    const r = c ? replay(c, ds, invs) : null;
    // the replay must land on the verified per-fund totals, or that fund gets no estimate
    const ok: Record<Fund, string | undefined> = { zakat: undefined, general: undefined };
    if (!c || !r) ok.zakat = ok.general = "campaign not found on chain";
    else {
      if (zs === null) ok.zakat = "the campaign's zakat ledger could not be read";
      else if (Math.abs(r.drawn.zakat - zs) > 10_000 || r.short.zakat) ok.zakat = "the payouts could not be matched to the zakat ledger";
      const gs = zs === null ? null : unitsOf(c.spent) - zs;
      if (gs === null) ok.general = "the campaign's zakat ledger could not be read";
      else if (Math.abs(r.drawn.general - gs) > 10_000 || r.short.general) ok.general = "the payouts could not be matched to the campaign totals";
    }
    for (const d of mine.filter((x) => x.campaign === id)) {
      const fund = fundOfDonation(d);
      const refunded = d.refund?.amount ?? 0;
      const reason = ok[fund];
      if (reason || !r) { out.push({ d, fund, paid: null, used: null, refunded, left: null, blocked: [], reason }); continue; }
      const paid = r.parts.get(d.pda) ?? [];
      const usedU = paid.reduce((t, p) => t + unitsOf(p.part), 0);
      const leftU = Math.max(0, unitsOf(d.amount) - usedU - unitsOf(refunded));
      // never "protect" more than the gift still holds
      let room = leftU;
      const blocked = (r.blocked.get(d.pda) ?? []).map((b) => { const p = Math.min(unitsOf(b.part), room); room -= p; return { inv: b.inv, part: usdOfUnits(p) }; }).filter((b) => b.part > 0);
      out.push({ d, fund, paid, used: usdOfUnits(usedU), refunded, left: usdOfUnits(leftU), blocked });
    }
  }
  return out;
}

/** "Your gift was spent": per paid invoice, the wallet's estimated part (only parts above zero). */
export function spentFeed(state: S, wallet: string) {
  const byInv = new Map<string, { key: string; invoice: InvoiceView; share: number; campaign: number; time: number; fund: Fund | "both" }>();
  for (const u of giftUses(state, wallet)) for (const p of u.paid ?? []) {
    const cur = byInv.get(p.inv.pda);
    const share = Math.round(((cur?.share ?? 0) + p.part) * U) / U;
    byInv.set(p.inv.pda, { key: p.inv.pda, invoice: p.inv, share, campaign: p.inv.campaign, time: paidAt(p.inv), fund: cur && cur.fund !== u.fund ? "both" : u.fund });
  }
  return [...byInv.values()].filter((x) => x.share > 0).sort((a, b) => b.time - a.time);
}
