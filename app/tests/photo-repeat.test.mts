// The earthquake sample showed three deliveries (2, 4 and 3 parcels) with one photo fingerprint and
// no word about it. The hash on chain stays; the page now says the photo repeats.
import { test } from "node:test";
import assert from "node:assert/strict";
import { photoCounts, repeatNote, SAME_PHOTO_NOTE } from "../lib/photoRepeat.ts";

const d = (pda: string, photo: string) => ({ pda, photo });
const invoices = [
  { deliveries: [d("a", "0076da9cf8aa"), d("b", "0076da9cf8aa")] },
  { deliveries: [d("c", "0076da9cf8aa")] },
  { deliveries: [d("e", "ffee")] },
  {},
];

test("a fingerprint used by several deliveries gets the note, a unique one does not", () => {
  const counts = photoCounts(invoices);
  assert.equal(counts.get("0076da9cf8aa"), 3);
  assert.equal(repeatNote(counts, "0076da9cf8aa"), SAME_PHOTO_NOTE);
  assert.equal(repeatNote(counts, "ffee"), null);
  assert.equal(repeatNote(undefined, "0076da9cf8aa"), null);
  assert.equal(SAME_PHOTO_NOTE, "Same sample photo as another delivery in this sample.");
});
