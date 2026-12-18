// Registered suppliers (demo data) and Turkish tax-number checks. Shared by the browser (invoice
// form) and the server (Auditor). Index = the three devnet supplier wallets in chain-config.json.
import cfg from "./chain-config.json";

export type Supplier = { key: string; name: string; vkn: string; city: string; since: number; sectors: string[] };

export const SUPPLIERS: Supplier[] = [
  { key: cfg.suppliers[0], name: "Kuzey Supply & Textiles Ltd.", vkn: "4820193752", city: "Kayseri", since: 2012, sectors: ["textile", "hygiene", "books", "construction"] },
  { key: cfg.suppliers[1], name: "Anadolu Food Distribution Inc.", vkn: "7345210985", city: "Malatya", since: 2009, sectors: ["food", "hygiene", "agri"] },
  { key: cfg.suppliers[2], name: "Ege Camping & Tents Co.", vkn: "6018472637", city: "Izmir", since: 2016, sectors: ["camp", "textile", "animal", "construction"] },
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
