// The sample deliveries reuse one stock photo, so several delivery records on Solana carry the same
// photo fingerprint. The hash on chain is never changed; the page says plainly when a fingerprint repeats.
type Inv = { deliveries?: { pda: string; photo: string }[] };

/** photo fingerprint → how many delivery records in this list carry it */
export function photoCounts(invoices: Inv[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const inv of invoices) for (const d of inv.deliveries ?? []) m.set(d.photo, (m.get(d.photo) ?? 0) + 1);
  return m;
}

export const SAME_PHOTO_NOTE = "Same sample photo as another delivery in this sample.";

/** The note for one delivery, or null when its photo fingerprint is used only once. */
export const repeatNote = (counts: Map<string, number> | undefined, photo: string) => ((counts?.get(photo) ?? 0) > 1 ? SAME_PHOTO_NOTE : null);
