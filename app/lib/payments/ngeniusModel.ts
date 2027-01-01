// B2: N-Genius answers, read without I/O so they are tested against fixtures shaped like the documented
// API (order create, order query, error body). providers.ts calls these. N-Genius stays inactive until
// NGENIUS_API_KEY and NGENIUS_OUTLET_REF are set: no button names it before that.
import type { ProviderOrder } from "./model";

type J = Record<string, unknown>;

/** The create answer: our reference and the hosted payment page (https only). */
export function ngCreateAnswer(j: J): { reference: string; payUrl: string } {
  const reference = typeof j.reference === "string" ? j.reference : "";
  const href = (j._links as { payment?: { href?: unknown } } | undefined)?.payment?.href;
  if (!reference || typeof href !== "string" || !href.startsWith("https://")) throw new Error("N-Genius did not return a payment page.");
  return { reference, payUrl: href };
}

/** The order as the query answer shows it. Refunds: _embedded["cnp:refund"] on the payment (ASSUMPTION, see providers.ts). */
export function ngOrderAnswer(j: J, outlet: string): ProviderOrder {
  const amount = j.amount as { currencyCode?: unknown; value?: unknown } | undefined;
  const pay = ((j._embedded as { payment?: unknown[] } | undefined)?.payment ?? [])[0] as { state?: unknown; _embedded?: Record<string, unknown[]> } | undefined;
  const refunds = (pay?._embedded?.["cnp:refund"] ?? []) as { amount?: { value?: unknown }; state?: unknown }[];
  const refundedFils = refunds.filter((x) => x.state !== "FAILED").reduce((t, x) => t + (Number(x.amount?.value) || 0), 0);
  return {
    outlet: typeof j.outletId === "string" ? j.outletId : outlet,
    reference: typeof j.reference === "string" ? j.reference : "",
    action: typeof j.action === "string" ? j.action : "",
    amountFils: Number(amount?.value),
    currency: typeof amount?.currencyCode === "string" ? amount.currencyCode : "",
    state: typeof pay?.state === "string" ? pay.state : "UNKNOWN",
    refundedFils,
    ...(typeof j.merchantOrderReference === "string" ? { merchantOrder: j.merchantOrderReference } : {}),
  };
}

/** An error answer in plain words; never the raw body (it can echo card data). */
export function ngErrorText(status: number, j: J | null): string {
  const first = ((j?.errors as { errorCode?: unknown; message?: unknown }[] | undefined) ?? [])[0];
  const code = typeof first?.errorCode === "string" ? first.errorCode : typeof j?.code === "number" || typeof j?.code === "string" ? String(j.code) : "";
  if (status === 401 || status === 403) return "N-Genius refused the credentials (check the API key and outlet).";
  if (status === 404) return "N-Genius does not know this order.";
  if (status === 409) return "N-Genius says this order reference is already used.";
  if (status === 422 || status === 400) return `N-Genius refused the order${code ? ` (${code})` : ""}.`;
  if (status >= 500) return "N-Genius is not answering properly right now. Nothing was charged by this call; try again later.";
  return `N-Genius answered HTTP ${status}.`;
}

/** B2: how often an open order is asked again: every 5 s for a minute, then slower, then stop (ask by hand). */
export function requeryDelay(n: number): number | null {
  if (n < 12) return 5_000;
  if (n < 24) return 15_000;
  return null;
}
