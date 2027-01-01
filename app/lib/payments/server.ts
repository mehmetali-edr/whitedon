// Guest card payments (test): quotes, payments and their verification. Server only.
// Every record sits under the work's own key prefix (lib/workStore), apart from live data.
import type { DayUse } from "../settlement/limits";
import "server-only";
import { randomBytes } from "node:crypto";
import { store, update } from "../store";
import { WORK_PREFIX, demoTtl } from "../workStore";
import { metaBySlug } from "../catalog";
import { zakatEligible } from "../zakat";
import { AANI_FEE_NOTE, methodProblem, simNext, simState, type SimOutcome } from "./model";
import { EXAMPLE_FEE_NOTE, MAX_FILS, MIN_FILS, aedToFils, applyOrder, exampleFee, filsText, type PayEvent, type PaymentRecord, type Purpose, type Step, type Terms } from "./model";
import { demoControlsOn, paymentsOn, usdCentsToFils } from "./prefill";
import { isOwner } from "./owner";
import { provider, providerFor, readSim, updateSim } from "./providers";
import { VAULT_MAX_FILS, countPaid, dayOf, fundsProblem, openFils, releaseUnpaid } from "../settlement/limits";
import { unitsOfFils, PARTNER_LABEL, appendAttempt, openingState, markPaid, quoteProblem, retryProblem, synthQuote, type Intent, type Mode, type SynthQuote } from "../settlement/model";

/** Payment pages are off in production unless GUEST_PAYMENTS=on; on in previews and locally unless =off. */
export const paymentsEnabled = () => paymentsOn({ GUEST_PAYMENTS: process.env.GUEST_PAYMENTS, VERCEL_ENV: process.env.VERCEL_ENV });
/** The demo controls (refund, chargeback, later steps) for simulated payments: see demoControlsOn. */
export const testControls = () => demoControlsOn({ GUEST_DEMO_CONTROLS: process.env.GUEST_DEMO_CONTROLS, VERCEL_ENV: process.env.VERCEL_ENV });

/** Explicit allowlist for test payments only. */
export const CARD_CAMPAIGNS = ["engineering-scholarships", "earthquake-relief"];

// Card receipts are separate from Solana. Check that the selected sample still accepts zakat.
async function checkRecipient(t: Terms) {
  if (t.purpose !== "zakat") return;
  const [{getState}, {ended}, {listOrgs}, {canTakeGifts}, {remainingNeed}] = await Promise.all([
    import("../server"), import("../chain"), import("../orgs"), import("../orgTypes"), import("../zakatAllocation")
  ]);
  const [state, orgs] = await Promise.all([getState(), listOrgs()]);
  const campaign = state.campaigns.find(c => c.id === t.campaign);
  if (!campaign || ended(campaign) || !canTakeGifts(orgs, t.recipient))
    throw new Error("This campaign is no longer available. Please select another one.");
  if (t.amountFils > usdCentsToFils(remainingNeed(campaign.goal, campaign.raised)))
    throw new Error("This amount exceeds the remaining campaign need. Reduce the amount or choose another campaign.");
}

const id = (n = 18) => randomBytes(n).toString("base64url");
const recKey = (pid: string) => WORK_PREFIX + "pay:" + pid;
const quoteKey = (q: string) => WORK_PREFIX + "pay-quote:" + q;
const orderKey = (ref: string) => WORK_PREFIX + "pay-order:" + ref;
const intentKey = (i: string) => WORK_PREFIX + "pay-intent:" + i;
const DUPES = WORK_PREFIX + "pay-dupes";
const QUOTE_SECONDS = 30 * 60;
type Quote = { terms: Terms; expiresAt: number; used?: string; settleQuote?: SynthQuote };

export function termsFor(slug: unknown, purpose: unknown, amountAed: unknown, method: unknown = "card", mode: unknown = "aed_only"): Terms {
  if (mode !== "aed_only" && mode !== "settlement_sim") throw new Error("Choose how this payment is accounted for.");
  if (method !== "card" && method !== "aani") throw new Error("Choose card or Aani.");
  const meta = typeof slug === "string" && CARD_CAMPAIGNS.includes(slug) ? metaBySlug(slug) : undefined;
  if (!meta) throw new Error("This campaign is unavailable for test payments.");
  if (purpose !== "zakat" && purpose !== "sadaqah") throw new Error("Choose zakat or sadaqah.");
  if (purpose === "zakat" && !zakatEligible(meta.category)) throw new Error("This campaign does not take zakat.");
  const fils = aedToFils(amountAed);
  if (fils === null) throw new Error("Enter an amount in dirhams, with at most two decimals.");
  if (fils < MIN_FILS || fils > MAX_FILS) throw new Error(`The amount must be between ${filsText(MIN_FILS)} and ${filsText(MAX_FILS)}.`);
  if (mode === "settlement_sim" && fils > VAULT_MAX_FILS) throw new Error(`At most ${filsText(VAULT_MAX_FILS)} can be sent to the campaign vault in one payment. Choose “Keep it in dirhams” for a larger amount.`);
  const problem = methodProblem(method, fils);
  if (problem) throw new Error(problem);
  return { campaign: meta.id, slug: meta.slug, title: meta.title, recipient: meta.org, purpose: purpose as Purpose, method, amountFils: fils, currency: "AED", ...(method === "aani" ? { feeFils: 0, feeNote: AANI_FEE_NOTE } : { feeFils: exampleFee(fils), feeNote: EXAMPLE_FEE_NOTE }), mode: mode as Mode };
}

/** R03: whether the settlement simulation can run here, and why not (shown before the person chooses). */
export async function simStatus() {
  const { simUnavailable } = await import("../settlement/server");
  // also closed, before anyone pays, when the partner could not fund even the smallest payment
  const why = (await simUnavailable()) ?? (await vaultFundsProblem(MIN_FILS, null));
  return { available: !why, reason: why, partner: PARTNER_LABEL, maxFils: VAULT_MAX_FILS };
}

/** Whether the partner's test wallet can fund this amount now, on top of the orders still open today. */
async function vaultFundsProblem(fils: number, campaign: number | null, now = Math.floor(Date.now() / 1000), own?: string) {
  const [{ partnerFunds }, { getState }, { MINT }] = await Promise.all([import("../settlement/server"), import("../server"), import("../chain")]);
  const mint = (campaign === null ? undefined : (await getState().catch(() => null))?.campaigns.find((c) => c.id === campaign)?.mint) ?? MINT.toBase58();
  const day = await store.get<DayUse>(DAY_KEY);
  const open = day && day.day === dayOf(now) ? releaseUnpaid(day, now) : null;
  const held = open ? openFils(open) - (own ? open.open?.[own]?.fils ?? 0 : 0) : 0;
  return fundsProblem(await partnerFunds(mint), unitsOfFils(fils), held > 0 ? unitsOfFils(held) : BigInt(0));
}

/** Step 1: the server fixes the terms. The person confirms these, and only these. */
export async function quote(slug: unknown, purpose: unknown, amountAed: unknown, method: unknown = "card", now = Math.floor(Date.now() / 1000), mode: unknown = "aed_only") {
  const terms = termsFor(slug, purpose, amountAed, method, mode);
  await checkRecipient(terms);
  // the simulation is refused, with the reason, wherever it cannot run (production today, the live program, mainnet…)
  let settleQuote: SynthQuote | undefined;
  if (terms.mode === "settlement_sim") {
    const s = await simStatus();
    if (!s.available) throw new Error(s.reason ?? "Sending to the vault is not available here.");
    const low = await vaultFundsProblem(terms.amountFils, terms.campaign, now);
    if (low) throw new Error(low);
    settleQuote = synthQuote(terms.amountFils, terms.feeFils, now);
  }
  const q = id(16);
  await store.set<Quote>(quoteKey(q), { terms, expiresAt: now + QUOTE_SECONDS, ...(settleQuote ? { settleQuote } : {}) }, demoTtl(quoteKey(q)));
  return { quoteId: q, terms, expiresAt: now + QUOTE_SECONDS, ...(settleQuote ? { settleQuote } : {}) };
}

/** Step 2: the confirmed quote becomes one payment and one provider order. A quote is used once. */
/** Tap could not make the order: the quote is kept, so the person may choose the simulated card for it. */
export class ProviderDown extends Error {}

export async function createPayment(quoteId: unknown, origin: string, ownerHash?: string, now = Math.floor(Date.now() / 1000), useSimulated = false, ipHash = "unknown") {
  if (typeof quoteId !== "string" || !/^[A-Za-z0-9_-]{20,30}$/.test(quoteId)) throw new Error("Confirm the payment again.");
  // R03 live: a payment to a campaign vault is reserved in today's limits before anything is opened or signed
  const peek = await store.get<Quote>(quoteKey(quoteId));
  if (peek && !peek.used && now < peek.expiresAt && peek.terms.mode === "settlement_sim") {
    // the partner's test wallet is looked at again, before the person is sent to a payment page
    const low = await vaultFundsProblem(peek.terms.amountFils, peek.terms.campaign, now, quoteId);
    if (low) throw new Error(low);
    await reserveToday(quoteId, ownerHash ?? "none", ipHash, peek.terms.amountFils, now);
  }
  const pid = id();
  let terms: Terms | null = null;
  let sq: SynthQuote | undefined;
  await update<Quote | null>(quoteKey(quoteId), null, (q) => {
    if (!q || q.used || now >= q.expiresAt) return q;
    terms = q.terms;
    sq = q.settleQuote;
    q.used = pid;
    return q;
  }, demoTtl(quoteKey(quoteId)));
  if (!terms) throw new Error("This confirmation has expired or was already used. Confirm the payment again.");
  const t: Terms = terms;
  await checkRecipient(t);
  // R03: one donation intent per confirmed quote; this payment is its first attempt
  const { environment } = await envOf();
  const intent: Intent = { id: id(), institution: t.recipient, campaign: t.campaign, environment, fund: t.purpose, amountFils: t.amountFils, currency: "AED", quoteId, quoteVersion: sq?.version ?? 0, mode: t.mode ?? "aed_only", attempts: [pid], ...(ownerHash ? { ownerHash } : {}), createdAt: now };
  await store.set(intentKey(intent.id), intent, demoTtl(intentKey(intent.id)));
  return openAttempt(pid, t, intent, sq, origin, ownerHash, now, useSimulated, quoteId);
}

const DAY_KEY = WORK_PREFIX + "settle-day";
async function reserveToday(key: string, browser: string, ip: string, fils: number, now: number) {
  const { reserve, limitsFrom } = await import("../settlement/limits");
  let problem: string | null = null;
  await update<DayUse | null>(DAY_KEY, null, (cur) => { const r = reserve(cur, { key, browser, ip, fils, now }, limitsFrom({ GUEST_SETTLEMENT_DAILY_AED: process.env.GUEST_SETTLEMENT_DAILY_AED })); problem = r.problem; return r.use; }, 3 * 86400);
  if (problem) throw new Error(problem);
}

async function envOf() {
  const [{ PROGRAM_ID }, { simEnv }, { clusterOf }] = await Promise.all([import("../chain"), import("../settlement/server"), import("../settlement/model")]);
  const e = await simEnv();
  return { environment: { program: PROGRAM_ID.toBase58(), cluster: clusterOf(e.genesis, e.rpc) } };
}

/** One provider order for one attempt of an intent. */
async function openAttempt(pid: string, t: Terms, intent: Intent, sq: SynthQuote | undefined, origin: string, ownerHash: string | undefined, now: number, useSimulated: boolean, quoteId?: string) {
  // the simulated card only when the person asks for it, never on its own
  const p = useSimulated ? providerFor("simulated") : provider(t.method ?? "card");
  // fix 3: the attempt is recorded BEFORE the provider is called, so an order opened while our call
  // timed out is never forgotten: the attempt stays unclear and blocks a second charge
  const base: PaymentRecord = { id: pid, provider: p.name, outlet: p.outlet, terms: t, ...(ownerHash ? { ownerHash } : {}), intent: intent.id, ...(sq ? { settleQuote: sq } : {}), state: "unknown", refundedFils: 0, opening: { at: now, payUrlGiven: false }, events: [{ at: now, source: "create", state: "unknown", note: "asking the provider to open an order" }], createdAt: now, updatedAt: now };
  await store.set(recKey(pid), base, demoTtl(recKey(pid)));
  let order: Awaited<ReturnType<typeof p.createOrder>>;
  try {
    order = await p.createOrder(t, pid, `${origin}/pay-card/return?ref=${pid}`, `${origin}/pay-card/return?ref=${pid}&cancelled=1`);
  } catch (e) {
    const timedOut = ["TimeoutError", "AbortError"].includes((e as Error).name) || /timed? ?out|aborted|fetch failed/i.test((e as Error).message);
    const at = Math.floor(Date.now() / 1000);
    await update<PaymentRecord | null>(recKey(pid), null, (x) => (x ? timedOut
      ? { ...x, review: "the provider did not answer when the order was opened; it may exist there", events: [...x.events, { at, source: "create", state: "unknown", note: "no answer from the provider: unclear until it is asked" }], updatedAt: at }
      : { ...x, state: "failed", reason: "the provider refused to open an order", opening: undefined, events: [...x.events, { at, source: "create", state: "failed", note: `no order opened: ${(e as Error).message.slice(0, 120)}` }], updatedAt: at } : x), demoTtl(recKey(pid)));
    if (timedOut) throw new Error("The payment provider did not answer. This attempt is kept as unclear; no second charge can start until it is checked.");
    if (p.name !== "tap" || !quoteId) throw e;
    // no Tap order was opened for this quote: release it for a second choice
    await update<Quote | null>(quoteKey(quoteId), null, (q) => { if (q && q.used === pid) delete q.used; return q; }, demoTtl(quoteKey(quoteId)));
    throw new ProviderDown((e as Error).message);
  }
  await update<PaymentRecord | null>(recKey(pid), null, (x) => (x ? { ...x, providerOrder: order.reference, ...(order.merchantOrder ? { merchantOrder: order.merchantOrder } : {}), state: "pending", opening: undefined, events: [...x.events, { at: now, source: "create", state: "pending", note: `order ${order.reference} created for ${filsText(t.amountFils)}` }], updatedAt: now } : x), demoTtl(recKey(pid)));
  await store.set(orderKey(order.reference), pid, demoTtl(orderKey(order.reference)));
  return { id: pid, payUrl: order.payUrl };
}

export const readPayment = (pid: string) => (/^[A-Za-z0-9_-]{24}$/.test(pid) ? store.get<PaymentRecord>(recKey(pid)) : Promise.resolve(null));
export const paymentByOrder = (ref: string) => store.get<string>(orderKey(ref));

const receiptNo = () => "TEST-" + new Date().toISOString().slice(0, 10).replace(/-/g, "") + "-" + randomBytes(4).toString("hex").toUpperCase();

/**
 * Return page, webhook and poll all land here: the order is read from the provider (never from the
 * request), checked against the stored terms and applied under the record's lock.
 */
export async function verify(pid: string, source: PayEvent["source"]): Promise<PaymentRecord | null> {
  const cur = await readPayment(pid);
  if (cur && !cur.providerOrder && cur.opening) {
    // an order call that never answered: cancelled only when no page could have reached the person
    const now = Math.floor(Date.now() / 1000);
    if (openingState({ openedAt: cur.opening.at, payUrlGiven: cur.opening.payUrlGiven }, now) === "cancelled")
      return update<PaymentRecord | null>(recKey(pid), null, (x) => (x && !x.providerOrder && x.state === "unknown" ? { ...x, state: "cancelled", opening: undefined, reason: "no order reached the payment page", events: [...x.events, { at: now, source: "poll", state: "cancelled", note: "the provider never answered and no payment page was shown: nobody could pay it" }], updatedAt: now } : x), demoTtl(recKey(pid)));
    return cur;
  }
  if (!cur?.providerOrder) return cur;
  const order = await providerFor(cur.provider).getOrder(cur.providerOrder);
  const now = Math.floor(Date.now() / 1000);
  // the record and its order index are kept alive together: both expire 90 days after the last change
  let out = await update<PaymentRecord | null>(recKey(pid), null, (r) => (r ? applyOrder(r, order, source, now, receiptNo) : r), demoTtl(recKey(pid)));
  if (out?.providerOrder) await store.set(orderKey(out.providerOrder), pid, demoTtl(orderKey(out.providerOrder)));
  if (out) out = await afterVerified(out, now);
  return out;
}

/**
 * R03, after every verification: the intent learns which attempt paid it (a later real charge is kept as
 * a possible duplicate, in the review queue, and never funded), then the settlement runs or resumes.
 */
async function afterVerified(r: PaymentRecord, now: number): Promise<PaymentRecord> {
  const ik = r.intent;
  if (!ik || !r.paidAt) return r;
  let dup = false, paidBy: string | undefined, quoteId: string | undefined;
  await update<Intent | null>(intentKey(ik), null, (i) => {
    if (!i || !i.attempts.includes(r.id)) return i;
    const m = markPaid(i, r.id);
    dup = m.duplicate;
    paidBy = m.intent.paidBy;
    quoteId = i.quoteId;
    return m.intent;
  }, demoTtl(intentKey(ik)));
  if (dup && !r.duplicateOf) {
    r = (await update<PaymentRecord | null>(recKey(r.id), null, (x) => (x && !x.duplicateOf ? { ...x, duplicateOf: paidBy, events: [...x.events, { at: now, source: "poll", state: x.state, note: `possible duplicate of ${paidBy}: kept for review, never funded` }] } : x), demoTtl(recKey(r.id)))) ?? r;
    await update<{ payment: string; intent: string; of?: string; at: number }[]>(DUPES, [], (q) => (q.some((x) => x.payment === r.id) ? q : [...q, { payment: r.id, intent: r.intent!, of: paidBy, at: now }]), demoTtl(DUPES));
  }
  if (r.duplicateOf || paidBy !== r.id || (r.terms.mode ?? "aed_only") !== "settlement_sim") return r;
  // paid: its amount now counts for the day it was opened on, once
  if (quoteId) await update<DayUse | null>(DAY_KEY, null, (d) => countPaid(d, quoteId!), 3 * 86400).catch(() => {});
  try {
    const { settleAfter } = await import("../settlement/server");
    await settleAfter({ id: r.id, key: ik, state: r.state, fund: r.terms.purpose, campaign: r.terms.campaign, grossFils: r.terms.amountFils, quote: r.settleQuote ?? null, mode: r.terms.mode, refundedFils: r.refundedFils });
  } catch {
    // the payment's own record is never lost to a settlement problem: the next poll resumes it
  }
  return r;
}

export const readIntent = (i: string) => store.get<Intent>(intentKey(i));

/**
 * R03 A2: a second attempt of the same donation. The last attempt is checked with the provider FIRST;
 * only a failed or cancelled one frees a new charge.
 */
export async function retryPayment(pid: string, owner: string | null, origin: string, ownerHash: string, useSimulated = false) {
  const r = await readPayment(pid);
  if (!r || !isOwner(r, owner)) throw new Error("Only the browser that started this payment can try it again.");
  if (!r.intent) throw new Error("This older payment cannot be retried here. Start a new one.");
  const i = await readIntent(r.intent);
  if (!i) throw new Error("This donation is no longer open. Start a new one.");
  const lastId = i.attempts[i.attempts.length - 1];
  const last = (await verify(lastId, "poll")) ?? (await readPayment(lastId));
  const problem = retryProblem(i.paidBy ? "succeeded" : (last?.state ?? null));
  if (problem) throw new Error(problem);
  const now = Math.floor(Date.now() / 1000);
  const next = id();
  // a fresh synthetic quote for the new attempt (the person sees it on the payment page)
  const sq = i.mode === "settlement_sim" ? synthQuote(r.terms.amountFils, r.terms.feeFils, now) : undefined;
  // fix 3: only one retry wins; the loser is told it is already being tried again
  await update<Intent | null>(intentKey(i.id), null, (x) => (x ? appendAttempt(x, lastId, next) : x), demoTtl(intentKey(i.id)));
  return openAttempt(next, r.terms, i, sq, origin, ownerHash, now, useSimulated);
}

/** R03 A3: an expired conversion quote stops the settlement; the owner confirms a new one here. */
export async function requote(pid: string, owner: string | null) {
  const r = await readPayment(pid);
  if (!r || !isOwner(r, owner)) throw new Error("Only the browser that made this payment can confirm a new quote.");
  if (r.terms.mode !== "settlement_sim" || !r.intent) throw new Error("This payment is AED only.");
  const now = Math.floor(Date.now() / 1000);
  if (!quoteProblem(r.settleQuote, r.terms.amountFils, now)) return verify(pid, "poll");
  const q = synthQuote(r.terms.amountFils, r.terms.feeFils, now);
  await update<PaymentRecord | null>(recKey(pid), null, (x) => (x ? { ...x, settleQuote: q, events: [...x.events, { at: now, source: "poll", state: x.state, note: `new test rate confirmed: ${q.units} token units` }] } : x), demoTtl(recKey(pid)));
  const { setQuote } = await import("../settlement/server");
  await setQuote(r.intent, q);
  return verify(pid, "poll");
}

// ---------------------------------------------------------------- simulated page and test controls
export async function simulatedPay(ref: string, outcome: SimOutcome, owner: string | null) {
  const o = await readSim(ref);
  if (!o) throw new Error("No such test order.");
  const r = await readPayment(o.merchantRef);
  if (!r || !isOwner(r, owner)) throw new Error("Only the browser that started this test payment can answer it.");
  const now = Math.floor(Date.now() / 1000);
  await updateSim(ref, (x) => { x.state = simNext(x, outcome, now); });
  return outcome === "cancel" && o.method !== "aani" ? o.cancelUrl : o.returnUrl;
}

/** What the simulated page shows: the method, the amount and how long the request waits. Nothing else. */
export async function simView(ref: string) {
  const o = await readSim(ref);
  if (!o) return null;
  const now = Math.floor(Date.now() / 1000);
  return { method: o.method ?? "card", state: simState(o, now), amountFils: o.amountFils, expiresAt: o.expiresAt ?? null, now, returnUrl: o.returnUrl };
}

export async function testControl(pid: string, action: "refund" | "refund_all" | "chargeback" | "settle" | "allocate" | "deliver", fils: number | undefined, owner: string | null) {
  if (!testControls()) throw new Error("Test controls are off here.");
  const r = await readPayment(pid);
  if (!r || (r.provider !== "simulated" && r.provider !== "tap") || !r.providerOrder) throw new Error("Test controls work on test payments only.");
  if (!isOwner(r, owner)) throw new Error("Only the browser that made this test payment can use its test controls.");
  const ref = r.providerOrder;
  const now = Math.floor(Date.now() / 1000);
  if (action === "refund" || action === "refund_all" || action === "chargeback") {
    if (r.provider !== "simulated") throw new Error("Demo refunds and chargebacks work on built-in test page payments only; a Tap test payment is not refunded from here.");
    await updateSim(ref, (o) => {
      if (o.state !== "CAPTURED" && o.state !== "PURCHASED") throw new Error("Only a completed payment can be refunded or charged back.");
      if (action === "chargeback") o.chargeback = true;
      else o.refundedFils = action === "refund_all" ? o.amountFils : Math.min(o.amountFils, o.refundedFils + Math.max(1, Math.floor(fils ?? 0)));
    });
    return verify(pid, "demo");
  }
  const step: Step = { at: now, source: "test control (preview)", evidence: action === "settle" ? "test settlement report" : action === "allocate" ? `test allocation note from ${r.terms.recipient}` : "test delivery record" };
  // keep every key of this payment alive together, so none is left behind when the others expire
  await store.set(orderKey(ref), pid, demoTtl(orderKey(ref)));
  if (r.provider === "simulated") await updateSim(ref, () => {});
  return update<PaymentRecord | null>(recKey(pid), null, (x) => {
    if (!x || x.state !== "succeeded" && x.state !== "refunded_partial") throw new Error("The payment has to be completed first.");
    if (action === "settle") x.settled ??= step;
    if (action === "allocate") { if (!x.settled) throw new Error("Settle it first."); x.allocated ??= step; }
    if (action === "deliver") { if (!x.allocated) throw new Error("Allocate it first."); x.delivered ??= step; }
    x.events.push({ at: now, source: "demo", state: x.state, note: `${action}: ${step.evidence}` });
    x.updatedAt = now;
    return x;
  }, demoTtl(recKey(pid)));
}

// ---------------------------------------------------------------- B3: receipt share links
const shareKey = (t: string) => WORK_PREFIX + "pay-share:" + t;
const sharesKey = (pid: string) => WORK_PREFIX + "pay-shares:" + pid;

/** The owner makes a share link for a finished payment; previews name it only with their consent. */
export async function createShare(pid: string, owner: string | null, previewConsent: boolean) {
  const r = await readPayment(pid);
  if (!r || !isOwner(r, owner)) throw new Error("Only the browser that made this payment can share it.");
  if (!r.receiptNo) throw new Error("Only a completed payment can be shared.");
  const { shareToken } = await import("./share");
  const s = { token: shareToken(), payment: pid, previewConsent, createdAt: Math.floor(Date.now() / 1000) };
  await store.set(shareKey(s.token), s, demoTtl(shareKey(s.token)));
  await update<string[]>(sharesKey(pid), [], (l) => [...l, s.token], demoTtl(sharesKey(pid)));
  return s;
}
export async function revokeShare(pid: string, owner: string | null, token: string) {
  const r = await readPayment(pid);
  if (!r || !isOwner(r, owner)) throw new Error("Only the browser that made this payment can revoke its links.");
  const l = (await store.get<string[]>(sharesKey(pid))) ?? [];
  if (!l.includes(token)) throw new Error("No such share link.");
  // no delete in the store: the token is kept as revoked, so the link stops working at once
  await store.set(shareKey(token), { token, revoked: true }, 7 * 86400);
  await update<string[]>(sharesKey(pid), [], (x) => x.filter((t) => t !== token), demoTtl(sharesKey(pid)));
  return { ok: true };
}
export async function listShares(pid: string) {
  const l = (await store.get<string[]>(sharesKey(pid))) ?? [];
  const out = await Promise.all(l.map((t) => store.get<{ token: string; previewConsent: boolean; createdAt: number; revoked?: boolean }>(shareKey(t))));
  return out.filter((x): x is { token: string; previewConsent: boolean; createdAt: number } => !!x && !x.revoked);
}
/** What a share link shows: the payment without its tracking id, owner controls or settlement link. */
export async function readShare(token: string) {
  const { validToken } = await import("./share");
  if (!validToken(token)) return null;
  const s = await store.get<{ token: string; payment: string; previewConsent: boolean; revoked?: boolean }>(shareKey(token));
  if (!s || s.revoked) return null;
  const r = await readPayment(s.payment);
  if (!r) return null;
  const settlement = r.terms.mode === "settlement_sim" && r.intent && !r.duplicateOf ? (await (await import("../settlement/server")).readSettlement(r.intent))?.state ?? null : null;
  return { share: s, payment: r, settlement };
}
