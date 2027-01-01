// How a campaign's zakat status is labelled. A campaign's category says it may take zakat; nobody has
// reviewed the sample campaigns, so the label says "sample, not reviewed" unless a review is recorded
// (POST /api/zakat-review). WhiteDon makes no religious ruling either way.
export type ZakatReview = { campaign: number; reviewer?: string; at?: number };

export const ZAKAT_NOT_REVIEWED = "Zakat category, sample, not reviewed";
export const ZAKAT_NOT_REVIEWED_SHORT = "Zakat category · sample";

export function zakatLabel(campaign: number, reviews: ZakatReview[] | null | undefined, short = false): string {
  const r = (reviews ?? []).filter((x) => x.campaign === campaign).sort((a, b) => (b.at ?? 0) - (a.at ?? 0))[0];
  if (r) return short ? "Zakat category · reviewed" : `Zakat category, reviewed${r.reviewer ? ` by ${r.reviewer}` : ""}`;
  return short ? ZAKAT_NOT_REVIEWED_SHORT : ZAKAT_NOT_REVIEWED;
}

export const ZAKAT_REFUND_NOTE = "General gifts are refundable. Unused zakat stays held; releasing it is not built yet.";

/** Said on every page where zakat can be paid. */
export const NOT_COLLECTOR = "Demo with test money. WhiteDon does not collect zakat or decide who is eligible. In a real campaign a licensed charity does both.";
