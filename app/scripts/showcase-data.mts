// What the showcase campaigns look like on the new rules (v6). Used by make-samples.mts (the
// invoice PDFs) and seed-showcase-v6.mts (the devnet transactions). Everything here is test data.
// The saplings and scholarships samples (ids 3e9+7, 3e9+9) replace 3e9+5 and 3e9+6, which had paid
// the test food supplier for saplings and a stipend; those two are now in the archive.
import { SUPPLIERS } from "../lib/suppliers";
import { SHOWCASE_IDS } from "../lib/catalog";

export type Gift = { usd: number; donor: number; zakat?: boolean };
export type Invoice = {
  /** File name (without .pdf) under public/samples. */
  file: string; no: string; date: string; supplier: number;
  qty: number; item: string; unit: number;
  /** What should happen to it. */
  end: "paid" | "vetoed" | "held";
  /** Photo under public/samples that the witness confirms with. */
  photo?: string;
  /** v8: the asnaf class (1-8) the charity tags it with, so the campaign's zakat may pay it. */
  asnaf?: number;
};
export type Step = { gift: Gift } | { invoice: Invoice } | { wait: number };

const [quake, library, mosque, animals, trees, scholars] = SHOWCASE_IDS;
const date = "2026-12-25";
export const STORY: Record<number, Step[]> = {
  [quake]: [
    { gift: { usd: 250, donor: 0 } }, { gift: { usd: 400, donor: 1 } }, { gift: { usd: 180, donor: 2 } },
    { invoice: { file: "sample-invoice-quake-tents", no: "SAMPLE-1001", date, supplier: 2, qty: 2, item: "Family tent (4-person)", unit: 390, end: "vetoed" } },
    // the gift the home page follows comes after the refused invoice, so its trail is one clean story
    { wait: 65 },
    { gift: { usd: 120, donor: 3 } },
    { invoice: { file: "sample-invoice-quake-food-parcels", no: "SAMPLE-1002", date, supplier: 1, qty: 3, item: "Food parcel (family, 1 week)", unit: 36, end: "paid", photo: "sample-photo-food-parcels.jpg" } },
    // a zakat gift (niyyah on chain) and the payout after it: the home page card follows this one
    { wait: 65 },
    { gift: { usd: 150, donor: 4, zakat: true } },
    { invoice: { file: "sample-invoice-quake-food-parcels-2", no: "SAMPLE-1003", date: "2026-12-26", supplier: 1, qty: 4, item: "Food parcel (family, 1 week)", unit: 36, end: "paid", photo: "sample-photo-food-parcels.jpg", asnaf: 2 } },
    // tagged before any approval (v9.1), so its receipt card shows the asnaf class and code confirmations
    { invoice: { file: "sample-invoice-quake-food-parcels-3", no: "SAMPLE-1004", date: "2026-12-27", supplier: 1, qty: 2, item: "Food parcel (family, 1 week)", unit: 36, end: "paid", photo: "sample-photo-food-parcels.jpg", asnaf: 2 } },
  ],
  [library]: [
    { gift: { usd: 300, donor: 1 } }, { gift: { usd: 150, donor: 4 } }, { gift: { usd: 100, donor: 0 } },
    { invoice: { file: "sample-invoice-library-books", no: "SAMPLE-2001", date, supplier: 0, qty: 40, item: "Children's book", unit: 6, end: "paid" } },
    { invoice: { file: "sample-invoice-library-shelves", no: "SAMPLE-2002", date, supplier: 0, qty: 3, item: "Bookshelf (oak)", unit: 310, end: "held" } },
  ],
  [mosque]: [
    { gift: { usd: 200, donor: 2 } }, { gift: { usd: 120, donor: 5 } },
    { invoice: { file: "sample-invoice-mosque-tiles", no: "SAMPLE-3001", date, supplier: 0, qty: 8, item: "Roof tile bundle", unit: 22, end: "paid" } },
  ],
  [animals]: [
    { gift: { usd: 150, donor: 3 } }, { gift: { usd: 90, donor: 4 } }, { gift: { usd: 60, donor: 1 } },
    { invoice: { file: "sample-invoice-animals-kennels", no: "SAMPLE-4001", date, supplier: 2, qty: 4, item: "Insulated kennel", unit: 45, end: "paid" } },
  ],
  [trees]: [
    { gift: { usd: 100, donor: 5 } }, { gift: { usd: 80, donor: 0 } },
    { invoice: { file: "sample-invoice-trees-saplings-nursery", no: "SAMPLE-5101", date: "2026-12-29", supplier: 4, qty: 100, item: "Pine / oak sapling", unit: 1.1, end: "paid" } },
  ],
  [scholars]: [
    { gift: { usd: 200, donor: 2 } }, { gift: { usd: 100, donor: 4, zakat: true } },
    { invoice: { file: "sample-invoice-scholarship-term-tuition", no: "SAMPLE-6102", date: "2026-12-29", supplier: 3, qty: 1, item: "Term tuition (1 student)", unit: 150, end: "paid", asnaf: 1 } },
  ],
};
export const describe = (i: Invoice) => `${i.qty} × ${i.item} @ $${i.unit}`;
export const supplierOf = (i: Invoice) => SUPPLIERS[i.supplier];
export const invoicesOf = (id: number) => STORY[id].flatMap((s) => ("invoice" in s ? [s.invoice] : []));
