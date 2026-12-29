// Payment providers behind one interface. Server only.
//
// - N-Genius (Network International) when NGENIUS_API_KEY and NGENIUS_OUTLET_REF are set.
// - Otherwise a simulated provider kept in the store: its page says plainly that it is a simulation
//   and asks for no card details.
//
// N-Genius calls follow their public API documentation as we understand it; marked ASSUMPTION where
// we could not check against a live sandbox:
//   token:  POST {base}/identity/auth/access-token, Authorization: Basic <API key>,
//           Content-Type: application/vnd.ni-identity.v1+json → { access_token }
//   order:  POST {base}/transactions/outlets/{outletRef}/orders, Bearer token,
//           Content-Type/Accept: application/vnd.ni-payment.v2+json,
//           { action: "PURCHASE", amount: { currencyCode: "AED", value: <fils> }, merchantOrderReference,
//             merchantAttributes: { redirectUrl, cancelUrl, skipConfirmationPage: true } }
//           → { reference, _links: { payment: { href } } }
//   read:   GET {base}/transactions/outlets/{outletRef}/orders/{reference}
//           → { reference, action, amount, outletId, _embedded: { payment: [{ state, … }] } }
import "server-only";
import { randomBytes } from "node:crypto";
import { store, update } from "../store";
import { WORK_PREFIX, demoTtl } from "../workStore";
import { AANI_EXPIRY_SECS, methodOf, simState, type Method, type ProviderName, type ProviderOrder, type Terms } from "./model";
import { tapConfig, tapProvider } from "./tap";

export interface Provider {
  name: ProviderName;
  outlet: string;
  createOrder(t: Terms, merchantRef: string, returnUrl: string, cancelUrl: string): Promise<{ reference: string; payUrl: string; merchantOrder?: string }>;
  getOrder(reference: string): Promise<ProviderOrder>;
}

const NG_BASE = process.env.NGENIUS_API_BASE || "https://api-gateway.sandbox.ngenius-payments.com";

function ngenius(apiKey: string, outlet: string): Provider {
  let token: { v: string; until: number } | null = null;
  const auth = async () => {
    if (token && Date.now() < token.until) return token.v;
    const r = await fetch(NG_BASE + "/identity/auth/access-token", { method: "POST", headers: { Authorization: "Basic " + apiKey, "Content-Type": "application/vnd.ni-identity.v1+json" }, cache: "no-store", signal: AbortSignal.timeout(10_000) });
    const j = (await r.json().catch(() => null)) as { access_token?: string; expires_in?: number } | null;
    if (!r.ok || !j?.access_token) throw new Error(`N-Genius sign-in failed (HTTP ${r.status})`);
    token = { v: j.access_token, until: Date.now() + Math.max(60, (j.expires_in ?? 300) - 30) * 1000 };
    return token.v;
  };
  const call = async (path: string, init: RequestInit = {}) => {
    const r = await fetch(NG_BASE + path, { ...init, headers: { Authorization: "Bearer " + (await auth()), "Content-Type": "application/vnd.ni-payment.v2+json", Accept: "application/vnd.ni-payment.v2+json" }, cache: "no-store", signal: AbortSignal.timeout(15_000) });
    const j: unknown = await r.json().catch(() => null);
    if (!r.ok || !j) throw new Error(`N-Genius answered HTTP ${r.status}`);
    return j as Record<string, unknown>;
  };
  return {
    name: "ngenius",
    outlet,
    async createOrder(t, merchantRef, returnUrl, cancelUrl) {
      // STUB: Aani would go through N-Genius too, but its order fields are not built or tested yet.
      if (methodOf(t) === "aani") throw new Error("Aani through N-Genius is not connected yet.");
      const j = await call(`/transactions/outlets/${encodeURIComponent(outlet)}/orders`, {
        method: "POST",
        body: JSON.stringify({ action: "PURCHASE", amount: { currencyCode: t.currency, value: t.amountFils }, merchantOrderReference: merchantRef, merchantAttributes: { redirectUrl: returnUrl, cancelUrl, skipConfirmationPage: true } }),
      });
      const reference = typeof j.reference === "string" ? j.reference : "";
      const href = (j._links as { payment?: { href?: unknown } } | undefined)?.payment?.href;
      if (!reference || typeof href !== "string" || !href.startsWith("https://")) throw new Error("N-Genius did not return a payment page.");
      return { reference, payUrl: href };
    },
    async getOrder(reference) {
      const j = await call(`/transactions/outlets/${encodeURIComponent(outlet)}/orders/${encodeURIComponent(reference)}`);
      const amount = j.amount as { currencyCode?: unknown; value?: unknown } | undefined;
      const pay = ((j._embedded as { payment?: unknown[] } | undefined)?.payment ?? [])[0] as { state?: unknown; _embedded?: Record<string, unknown[]> } | undefined;
      // ASSUMPTION: refunds are listed under the payment's _embedded["cnp:refund"], each with an amount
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
      };
    },
  };
}

// ---------------------------------------------------------------- simulated provider
export type SimOrder = ProviderOrder & { merchantRef: string; returnUrl: string; cancelUrl: string; method?: Method; expiresAt?: number };
export const SIM_OUTLET = "simulated-outlet";
const simKey = (ref: string) => WORK_PREFIX + "sim-order:" + ref;
export const readSim = (ref: string) => store.get<SimOrder>(simKey(ref));
/** Only the simulated page and the preview's test controls change a simulated order. */
export const updateSim = (ref: string, f: (o: SimOrder) => void) => update<SimOrder | null>(simKey(ref), null, (o) => { if (o) f(o); return o; }, demoTtl(simKey(ref)));

const simulated: Provider = {
  name: "simulated",
  outlet: SIM_OUTLET,
  async createOrder(t, merchantRef, returnUrl, cancelUrl) {
    const reference = "SIM-" + randomBytes(9).toString("base64url");
    const method = methodOf(t);
    await store.set<SimOrder>(simKey(reference), { outlet: SIM_OUTLET, reference, action: "PURCHASE", amountFils: t.amountFils, currency: t.currency, state: "STARTED", refundedFils: 0, merchantRef, returnUrl, cancelUrl, method, ...(method === "aani" ? { expiresAt: Math.floor(Date.now() / 1000) + AANI_EXPIRY_SECS } : {}) }, demoTtl(simKey(reference)));
    return { reference, payUrl: `/pay-card/simulated/${reference}` };
  },
  async getOrder(reference) {
    const o = await readSim(reference);
    if (!o) throw new Error("No such simulated order.");
    return { outlet: o.outlet, reference: o.reference, action: o.action, amountFils: o.amountFils, currency: o.currency, state: simState(o, Math.floor(Date.now() / 1000)), refundedFils: o.refundedFils, chargeback: o.chargeback };
  },
};

/**
 * The provider a new payment uses. Aani is always the simulation. Card: N-Genius when its keys are
 * set, else Tap when a Tap TEST key is set, else the simulation.
 */
export function provider(method: Method = "card"): Provider {
  if (method === "aani") return simulated;
  const key = process.env.NGENIUS_API_KEY, outlet = process.env.NGENIUS_OUTLET_REF;
  if (key && outlet) return ngenius(key, outlet);
  const tap = tapConfig();
  return tap.key ? tapProvider(tap.key) : simulated;
}
/** Which card provider is in use here, and why Tap is not, for the status line. */
export function cardProviderInfo(): { name: ProviderName; note: string } {
  if (process.env.NGENIUS_API_KEY && process.env.NGENIUS_OUTLET_REF) return { name: "ngenius", note: "N-Genius" };
  const tap = tapConfig();
  if (tap.key) return { name: "tap", note: "Tap test mode" };
  return { name: "simulated", note: tap.problem === "not set" ? "simulation (no provider connected)" : `simulation (Tap key ${tap.problem})` };
}
/** The provider a stored payment was made with: a simulated payment is never read from N-Genius. */
export function providerFor(name: ProviderName): Provider {
  if (name === "simulated") return simulated;
  if (name === "tap") {
    const tap = tapConfig();
    if (!tap.key) throw new Error(`The Tap test key is ${tap.problem} on this server.`);
    return tapProvider(tap.key);
  }
  const key = process.env.NGENIUS_API_KEY, outlet = process.env.NGENIUS_OUTLET_REF;
  if (!key || !outlet) throw new Error("N-Genius keys are not set on this server.");
  return ngenius(key, outlet);
}
