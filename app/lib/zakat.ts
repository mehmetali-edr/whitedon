// Zakat vs sadaqah, and the eight classes of zakat recipients (asnaf, Qur'an 9:60).
// The on-chain rule (programs/whitedon zakat_eligible) lets zakat reach only disaster relief (0)
// and scholarships (5); everything here follows that rule so the site and the program agree.
// The labels are our reading of common scholarly views, not a fatwa.
import type { CampaignMeta } from "./catalog";

export const ELIGIBILITY_NOTE = "Which causes take zakat follows each campaign's category on Solana; WhiteDon makes no religious ruling, so ask your own scholar if unsure.";

export type AsnafKey = "fuqara" | "masakin" | "amilin" | "muallafa" | "riqab" | "gharimin" | "fisabilillah" | "ibnsabil";
export const ASNAF: { key: AsnafKey; name: string; en: string; tr: string }[] = [
  { key: "fuqara", name: "Fuqara", en: "the poor", tr: "fakirler" },
  { key: "masakin", name: "Masakin", en: "the needy", tr: "miskinler" },
  { key: "amilin", name: "Amilin", en: "zakat workers", tr: "zekât görevlileri" },
  { key: "muallafa", name: "Muallafa", en: "those whose hearts are to be reconciled", tr: "kalpleri ısındırılacaklar" },
  { key: "riqab", name: "Riqab", en: "freeing captives", tr: "esirlerin kurtarılması" },
  { key: "gharimin", name: "Gharimin", en: "people in debt", tr: "borçlular" },
  { key: "fisabilillah", name: "Fi sabilillah", en: "in the way of God", tr: "Allah yolunda" },
  { key: "ibnsabil", name: "Ibn sabil", en: "stranded travellers", tr: "yolda kalmışlar" },
];
export const asnafInfo = (k: AsnafKey) => ASNAF.find((a) => a.key === k)!;

/** Campaign categories the program accepts zakat for: 0 disaster relief, 5 scholarships. */
export const ZAKAT_CATEGORIES = [0, 5] as const;
export const zakatEligible = (category: number) => (ZAKAT_CATEGORIES as readonly number[]).includes(category);

/** Default classes per category, used when a campaign names none. */
const DEFAULT_ASNAF: Record<number, AsnafKey[]> = {
  0: ["fuqara", "masakin"], // families who lost their homes
  5: ["fuqara"], // students who cannot pay their studies
};

export type Fund = "zakat" | "sadaqah";
export const fundOf = (category: number): Fund => (zakatEligible(category) ? "zakat" : "sadaqah");

/** The asnaf classes a campaign serves; empty for sadaqah-only campaigns. */
export function asnafOf(meta: Pick<CampaignMeta, "category"> & { asnaf?: AsnafKey[] }): AsnafKey[] {
  if (!zakatEligible(meta.category)) return [];
  return meta.asnaf?.length ? meta.asnaf : DEFAULT_ASNAF[meta.category] ?? ["fuqara"];
}

export const asnafLabel = (keys: AsnafKey[]) => keys.map((k) => asnafInfo(k).name).join(", ");
export const asnafLong = (keys: AsnafKey[]) => keys.map((k) => `${asnafInfo(k).name} (${asnafInfo(k).en})`).join(", ");

/** Why a category is sadaqah-only, in one line. */
export const SADAQAH_WHY: Record<number, string> = {
  1: "A library serves everyone, not a named class of recipients",
  2: "Most scholars do not count building or repairing mosques as zakat",
  3: "Most scholars count help for animals as sadaqah, not zakat",
  4: "Most scholars count tree planting as sadaqah, not zakat",
};
