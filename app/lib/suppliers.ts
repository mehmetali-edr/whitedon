// Test suppliers (made up; the wallets are WhiteDon's devnet test keys) and Turkish tax-number checks. Shared by the browser (invoice
// form) and the server (Auditor). Indexes 0-2 = the devnet supplier wallets in chain-config.json; 3-4 are sample-only.
import cfg from "./chain-config.json";

export type Supplier = { key: string; name: string; vkn: string; city: string; since: number; sectors: string[] };

export const SUPPLIERS: Supplier[] = [
  { key: cfg.suppliers[0], name: "Test supplier A, goods (sample role)", vkn: "4820193752", city: "Brimsolde", since: 2012, sectors: ["textile", "hygiene", "books", "construction"] },
  { key: cfg.suppliers[1], name: "Test supplier B, food (sample role)", vkn: "7345210985", city: "Kestovar", since: 2009, sectors: ["food", "hygiene", "agri"] },
  { key: cfg.suppliers[2], name: "Test supplier C, shelter (sample role)", vkn: "6018472637", city: "Hollowquay", since: 2016, sectors: ["camp", "textile", "animal", "construction"] },
  // D and E were added for the scholarship and sapling samples, which had been paid to the food supplier.
  // Their keys are test keys on the maintainer's machine only (.keys/supplier-3, -4), not on the web server.
  { key: "E7kSGGtRdsXT7ZX1JCV861rdoDHVXRmufsApP8vNcr7z", name: "Test supplier D, education provider (sample role)", vkn: "5830129466", city: "Tolvarin", since: 2011, sectors: ["education", "books"] },
  { key: "GrLyJrWTduRJyGLh8vMKdVMLZo9RyEzXmtpD5ufMFp7x", name: "Test supplier E, tree nursery (sample role)", vkn: "9172640380", city: "Vellamar", since: 2014, sectors: ["agri", "trees"] },
];

export const supplierByKey = (k: string) => SUPPLIERS.find((s) => s.key === k);

/** Turkish tax number (VKN) checksum (10 digits). A wrong checksum means the number was made up or mistyped. */
export function validVkn(v: string) {
  if (!/^\d{10}$/.test(v)) return false;
  const d = [...v].map(Number);
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    const t = (d[i] + (9 - i)) % 10;
    let x = (t * 2 ** (9 - i)) % 9;
    if (t !== 0 && x === 0) x = 9;
    sum += x;
  }
  return (10 - (sum % 10)) % 10 === d[9];
}

/** e-Fatura / e-Arşiv ETTN: a UUID printed on every Turkish e-invoice. Format check only (no live GİB lookup). */
export const validEttn = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v.trim());

/** Extra invoice details the organiser enters (kept off chain, like the Auditor's notes). */
export type InvoiceMeta = { invoiceNo: string; vkn: string; date: string; ettn?: string; order?: string };
