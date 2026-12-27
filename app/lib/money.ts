// Reading an amount the donor typed (pure, unit-tested). "10,50 USD" is ten dollars fifty;
// "1.000 USD" follows the donor's number format (Turkish: one thousand; English: one); a currency
// WhiteDon does not take is reported, never converted silently.
export type Lang = "en" | "tr";
export type Money = { amount: number; currency: "USD" } | { amount: number; currency: string; unsupported: true } | null;

const CUR: [RegExp, string][] = [
  [/^(usd|dollars?|bucks|dolar|us\$|\$)$/i, "USD"],
  [/^(tl|try|lira|₺|türk lirası)$/i, "TRY"],
  [/^(eur|euros?|€|avro)$/i, "EUR"],
  [/^(gbp|pounds?|£|sterlin)$/i, "GBP"],
];
const curOf = (s: string) => CUR.find(([re]) => re.test(s.trim()))?.[1];

/** One number in the donor's format. */
export function parseNumber(raw: string, lang: Lang): number | null {
  let s = raw.replace(/\s/g, "");
  if (!/^\d[\d.,]*$/.test(s)) return null;
  const dot = s.lastIndexOf("."), comma = s.lastIndexOf(",");
  if (dot >= 0 && comma >= 0) {
    // both: the last one is the decimal mark
    const dec = dot > comma ? "." : ",";
    s = s.split(dec === "." ? "," : ".").join("").replace(dec, ".");
  } else if (comma >= 0) {
    // "10,50" decimal; "1,000" / "12,500,000" thousands in English, decimal in Turkish only if 1-2 digits follow
    if (/^\d{1,3}(,\d{3})+$/.test(s) && lang === "en") s = s.split(",").join("");
    else if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(",", ".");
    else if (/^\d{1,3}(,\d{3})+$/.test(s)) s = s.split(",").join("");
    else return null;
  } else if (dot >= 0) {
    // "1.000" / "12.500.000" thousands in Turkish; in English a dot is the decimal mark
    if (/^\d{1,3}(\.\d{3})+$/.test(s) && lang === "tr") s = s.split(".").join("");
    else if (!/^\d+\.\d+$/.test(s)) return null;
  }
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

/** The first amount in a sentence, with its currency (USD when only "$" or "dollars"; null when no amount). */
export function parseMoney(text: string, lang: Lang): Money {
  const t = text.replace(/\u00a0/g, " ");
  const re = /(\$|€|£|₺|us\$)?\s?(\d[\d.,\s]*\d|\d)\s?(k\b)?\s?(usd|dollars?|bucks|dolar|tl\b|try\b|lira|türk lirası|eur\b|euros?|avro|gbp\b|pounds?|sterlin|€|£|₺|\$)?/i;
  const m = t.match(re);
  if (!m) return null;
  const pre = m[1], post = m[4];
  if (!pre && !post) return null;
  let n = parseNumber(m[2].trim(), lang);
  if (n === null) return null;
  if (m[3]) n *= 1000;
  const currency = curOf(pre ?? post ?? "") ?? "USD";
  return currency === "USD" ? { amount: n, currency } : { amount: n, currency, unsupported: true };
}
