// R03 live: gifts the settlement partner signs (the card settlement simulation) are test tokens from a
// partner key, not a guest's gift. ONE place splits them out of the chain snapshot, so no screen counts
// them as a donor, a gift or "raised":
//  - campaign.raised / zakatRaised / donationCount are the real givers' figures;
//  - campaign.sim holds the simulated part (the vault on chain does contain it);
//  - state.donations holds only real gifts; state.simDonations the simulated ones;
//  - chainOf(c) gives the chain's own figures back, for vault and refund arithmetic.
// Partners are recognised by address: the current one and any earlier ones (a key can be replaced).
import type { CampaignView, ChainState, DonationView } from "./chain";

const list = (s: string | undefined) => (s ?? "").split(",").map((x) => x.trim()).filter(Boolean);
/** Every partner address ever used: NEXT_PUBLIC_SETTLEMENT_PARTNER plus NEXT_PUBLIC_SETTLEMENT_PARTNERS (earlier keys). */
export const partnerAddresses = (env: Record<string, string | undefined> = {
  NEXT_PUBLIC_SETTLEMENT_PARTNER: process.env.NEXT_PUBLIC_SETTLEMENT_PARTNER,
  NEXT_PUBLIC_SETTLEMENT_PARTNERS: process.env.NEXT_PUBLIC_SETTLEMENT_PARTNERS,
}) => [...new Set([...list(env.NEXT_PUBLIC_SETTLEMENT_PARTNER), ...list(env.NEXT_PUBLIC_SETTLEMENT_PARTNERS)])];

export type SimPart = { raised: number; zakat: number; count: number };
const cents = (x: number) => Math.round(x * 1e6);
const sub = (a: number, b: number) => (cents(a) - cents(b)) / 1e6;

/** Splits partner-signed gifts out of a snapshot. Idempotent: a snapshot already split is returned as is. */
export function splitSimulated<S extends Pick<ChainState, "campaigns" | "donations"> & { simDonations?: DonationView[] }>(s: S, partners: string[]): S & { simDonations: DonationView[] } {
  if (s.simDonations) return s as S & { simDonations: DonationView[] };
  const set = new Set(partners);
  const sim = set.size ? s.donations.filter((d) => set.has(d.donor)) : [];
  if (!sim.length) return { ...s, simDonations: [] };
  const by = new Map<number, SimPart>();
  for (const d of sim) {
    const p = by.get(d.campaign) ?? { raised: 0, zakat: 0, count: 0 };
    by.set(d.campaign, { raised: (cents(p.raised) + cents(d.amount)) / 1e6, zakat: d.kindId === 1 ? (cents(p.zakat) + cents(d.amount)) / 1e6 : p.zakat, count: p.count + 1 });
  }
  const campaigns = s.campaigns.map((c): CampaignView => {
    const p = by.get(c.id);
    return p ? { ...c, raised: sub(c.raised, p.raised), zakatRaised: sub(c.zakatRaised, p.zakat), donationCount: c.donationCount - p.count, sim: p } : c;
  });
  return { ...s, campaigns, donations: s.donations.filter((d) => !set.has(d.donor)), simDonations: sim };
}

/** The chain's own figures (real + simulated): for the vault, refund pools and index arithmetic. */
export function chainOf<C extends Pick<CampaignView, "raised" | "zakatRaised"> & { donationCount?: number; sim?: SimPart }>(c: C): C {
  if (!c.sim) return c;
  return { ...c, raised: (cents(c.raised) + cents(c.sim.raised)) / 1e6, zakatRaised: (cents(c.zakatRaised) + cents(c.sim.zakat)) / 1e6, ...(typeof c.donationCount === "number" ? { donationCount: c.donationCount + c.sim.count } : {}), sim: undefined };
}

export const SIM_LINE = (usd: string) => `Card payments (test): ${usd}`;
