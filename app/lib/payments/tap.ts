// Tap Payments, test mode only. Server only. Used when TAP_SECRET_KEY holds a Tap TEST secret key
// (sk_test_…); a live key is refused. The person types a test card on Tap's own page: WhiteDon never
// sees card data. The shared test key is public, so nothing personal is sent: a placeholder
// customer, an opaque order reference, and a return address that carries no payment id.
import "server-only";
import { randomBytes } from "node:crypto";
import type { Provider } from "./providers";
import { TAP_EXPIRY_MINUTES, TAP_OUTLET, filsToTap, tapKeyProblem, tapOrder, type TapCharge } from "./tapModel";

const BASE = "https://api.tap.company/v2";

export const tapConfig = () => {
  const key = process.env.TAP_SECRET_KEY;
  const problem = tapKeyProblem(key);
  return problem ? { key: null, problem } : { key: key as string, problem: null };
};

async function call(key: string, path: string, init: RequestInit = {}): Promise<TapCharge & { errors?: { description?: string }[] }> {
  let r: Response;
  try {
    r = await fetch(BASE + path, { ...init, headers: { Authorization: "Bearer " + key, "Content-Type": "application/json", Accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(15_000) });
  } catch (e) {
    throw new Error(`Tap's test service could not be reached (${(e as Error).name === "TimeoutError" ? "timed out" : "network error"}). Try again in a moment.`);
  }
  const text = await r.text();
  let j: unknown;
  try { j = JSON.parse(text); } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
    throw new Error(`Tap's test service answered HTTP ${r.status} without data. Try again in a moment.`);
  }
  const body = j as TapCharge & { errors?: { description?: string }[] };
  if (!r.ok) throw new Error(`Tap refused the request (HTTP ${r.status}${body.errors?.[0]?.description ? `: ${body.errors[0].description}` : ""}).`);
  return body;
}

export function tapProvider(key: string): Provider {
  return {
    name: "tap",
    outlet: TAP_OUTLET,
    async createOrder(t, _merchantRef, returnUrl) {
      const order = "wd-" + randomBytes(9).toString("base64url");
      const origin = new URL(returnUrl).origin;
      const c = await call(key, "/charges", {
        method: "POST",
        body: JSON.stringify({
          amount: filsToTap(t.amountFils),
          currency: t.currency,
          customer: { first_name: "Test", last_name: "Donor", email: "test.donor@example.com" },
          source: { id: "src_card" },
          // Tap adds tap_id (the charge id); the payment id never goes to Tap
          redirect: { url: `${origin}/pay-card/return` },
          post: { url: `${origin}/api/payments/webhook?provider=tap` },
          reference: { transaction: order, order, idempotent: order },
          description: "WhiteDon test payment (no real money)",
          // a page left stuck closes the charge after 10 minutes (Tap: 5 to 60, default 30)
          transaction: { expiry: { period: TAP_EXPIRY_MINUTES, type: "MINUTE" } },
        }),
      });
      const url = c.transaction?.url;
      if (typeof c.id !== "string" || typeof url !== "string" || !url.startsWith("https://")) throw new Error("Tap did not return a payment page.");
      if (c.live_mode !== false) throw new Error("Tap answered with a charge that is not in test mode, so it was not used.");
      return { reference: c.id, payUrl: url, merchantOrder: order };
    },
    async getOrder(reference) {
      if (!/^chg_[A-Za-z0-9]+$/.test(reference)) throw new Error("Not a Tap charge id.");
      return tapOrder(await call(key, `/charges/${reference}`));
    },
  };
}
