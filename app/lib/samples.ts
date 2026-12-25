// Sample files the site hosts itself (public/samples). An invoice's on-chain `uri` points at its PDF;
// a delivery only carries the photo's SHA-256, so known sample photos are looked up by that hash.
import type { InvoiceView } from "./chain";

export const SAMPLE_PHOTO = {
  path: "/samples/sample-photo-food-parcels.jpg",
  sha256: "0076da9cf8a5bff077c2469518614a91a69f9006a7b4c69b34e6019b70ef02cc",
  caption: "Sample photo (stock picture from Unsplash, not a real delivery)",
};
/** The hosted PDF of an invoice, when its uri names one of ours. Anything else on chain is not trusted as a link. */
export const invoiceFile = (inv: Pick<InvoiceView, "uri">) => (/^\/samples\/[\w-]+\.pdf$/.test(inv.uri) ? inv.uri : null);
export const deliveryPhoto = (sha256: string) => (sha256 === SAMPLE_PHOTO.sha256 ? SAMPLE_PHOTO.path : null);
