// B4: bank transfer (IBAN) test. A unique reference per expected transfer, a synthetic bank statement,
// and a review queue for every line that does not match. Pure; no bank is connected.

/** A sample IBAN for the test only (a made-up account number, valid format). Never a real account. */
export const TEST_IBAN = "AE07 0331 2345 6789 0123 456";
export const TEST_BANK_NOTE = "Test only: no bank is connected and no transfer to this IBAN is ever read.";

const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const mod97 = (s: string) => [...s].reduce((r, ch) => (r * (/[0-9]/.test(ch) ? 10 : 100) + (/[0-9]/.test(ch) ? Number(ch) : ch.charCodeAt(0) - 55)) % 97, 0);

/** "WD" + 8 letters/digits (no 0/O/1/I) + 2 check digits, e.g. WD7KQ2M9XA42: a typo is caught. */
export function transferReference(random: Uint8Array): string {
  const body = [...random.slice(0, 8)].map((b) => ALPHA[b % ALPHA.length]).join("");
  const check = String(98 - mod97(body + "WD00")).padStart(2, "0");
  return "WD" + body + check;
}
export const validReference = (r: string) => /^WD[A-HJ-NP-Z2-9]{8}\d{2}$/.test(r) && String(98 - mod97(r.slice(2, 10) + "WD00")).padStart(2, "0") === r.slice(10);

export type Expected = { ref: string; amountFils: number; campaign: number; purpose: string; matched?: string };
export type StatementLine = { id: string; date: string; amountFils: number; currency: string; text: string };
export type MatchResult = { matched: { line: StatementLine; ref: string }[]; review: { line: StatementLine; reason: string }[] };

/** Reads a synthetic statement: one line per transfer, "id,date,amount,currency,text". */
export function parseStatement(csv: string): StatementLine[] {
  return csv.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !/^id,/i.test(l)).map((l) => {
    const [id = "", date = "", amount = "", currency = "", ...text] = l.split(",");
    const f = /^\d+(\.\d{1,2})?$/.test(amount.trim()) ? Math.round(Number(amount) * 100) : NaN;
    return { id: id.trim(), date: date.trim(), amountFils: f, currency: currency.trim().toUpperCase(), text: text.join(",").trim() };
  });
}

/** Each line matches one expected transfer by its reference and exact amount; anything else is for review. */
export function matchStatement(lines: StatementLine[], expected: Expected[]): MatchResult {
  const out: MatchResult = { matched: [], review: [] };
  const byRef = new Map(expected.map((e) => [e.ref, e]));
  const seenLines = new Set<string>(), usedRefs = new Set(expected.filter((e) => e.matched).map((e) => e.ref));
  for (const line of lines) {
    if (!line.id || seenLines.has(line.id)) { out.review.push({ line, reason: "the same statement line appears twice" }); continue; }
    seenLines.add(line.id);
    const refs = [...new Set((line.text.toUpperCase().replace(/\s/g, "").match(/WD[A-Z0-9]{10}/g) ?? []))];
    const valid = refs.filter(validReference);
    if (!refs.length) { out.review.push({ line, reason: "no WhiteDon reference in the transfer text" }); continue; }
    if (!valid.length) { out.review.push({ line, reason: "the reference has a typo (its check digits do not match)" }); continue; }
    if (valid.length > 1) { out.review.push({ line, reason: "more than one reference in the transfer text" }); continue; }
    const e = byRef.get(valid[0]);
    if (!e) { out.review.push({ line, reason: "the reference is not one we issued" }); continue; }
    if (usedRefs.has(e.ref)) { out.review.push({ line, reason: "this reference was already paid: a possible duplicate transfer" }); continue; }
    if (line.currency !== "AED") { out.review.push({ line, reason: `the currency is ${line.currency || "missing"}, not AED` }); continue; }
    if (line.amountFils !== e.amountFils) { out.review.push({ line, reason: `the amount is ${Number.isNaN(line.amountFils) ? "unreadable" : (line.amountFils / 100).toFixed(2)}, not ${(e.amountFils / 100).toFixed(2)}` }); continue; }
    usedRefs.add(e.ref);
    out.matched.push({ line, ref: e.ref });
  }
  return out;
}

/**
 * A synthetic statement for one expected transfer: a wrong amount, a line that matches exactly, a typo in
 * the reference, no reference, and the matching line sent twice. Deterministic for the same input.
 */
export function synthStatement(e: Expected, date: string, seq: string): string {
  const typo = e.ref.slice(0, 6) + (e.ref[6] === "K" ? "M" : "K") + e.ref.slice(7);
  const aed = (f: number) => (f / 100).toFixed(2);
  const L = (n: number) => `${seq}-${n}`;
  return [
    "id,date,amount,currency,text",
    `${L(2)},${date},${aed(e.amountFils - 100)},AED,Transfer ${e.ref}`,
    `${L(1)},${date},${aed(e.amountFils)},AED,Transfer ${e.ref}`,
    `${L(3)},${date},${aed(e.amountFils)},AED,Transfer ${typo}`,
    `${L(4)},${date},${aed(e.amountFils)},AED,Zakat gift`,
    `${L(1)},${date},${aed(e.amountFils)},AED,Transfer ${e.ref}`,
  ].join("\n");
}
