export const DRAFT = "whitedon-zakat-checkout";
export const draftAge = 30 * 60 * 1000;
export type Draft = { slug: string; amount: string; at: number };

export function readDraft(raw: string | null, now: number): Draft | null {
  if (!raw) return null;
  try {
    const d = JSON.parse(raw);
    if (!d || typeof d.slug !== "string" || !/^[a-z0-9-]{0,120}$/.test(d.slug) ||
      typeof d.amount !== "string" || !/^\d{0,12}(\.\d{0,2})?$/.test(d.amount) ||
      !Number.isSafeInteger(d.at) || d.at > now || now - d.at > draftAge) return null;
    return { slug: d.slug, amount: d.amount, at: d.at };
  } catch { return null; }
}

export function checkoutProblem(c: {closed: boolean; verified: boolean; approved: boolean; remaining: number}) {
  if (c.closed) return "Campaign closed";
  if (!c.verified) return "Organization not verified";
  if (!c.approved) return "Eligibility review required";
  if (c.remaining <= 0) return "Funding goal reached";
  return null;
}
