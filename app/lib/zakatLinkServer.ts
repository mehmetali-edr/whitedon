// R02 server side: the review and the record for a payment on /zakat/pay, and guest AED test payments
// counted toward the practice period. Rules in lib/zakatLink (pure, unit-tested).
//
// What a direct call to the program cannot enforce (it only knows campaigns and donations): the person,
// the period, the fixed estimate, the eligibility review, "more than is left" and the guest match.
// Those live in the signed records and are checked here; the program still refuses zakat for a
// campaign outside the zakat categories, a closed campaign and a gift above what the vault takes.
import "server-only";
import bs58 from "bs58";
import { store, withKeyLock } from "./store";
import { WORK_PREFIX, demoTtl } from "./workStore";
import { DEMO_TRACK, hawlView, personOf, prepare, zakatState, type ZakatState } from "./hawl";
import { campaignProblem, claimOnce, correctionsFor, guestNet, matchMessage, matchProblem, overpayProblem, periodGate, PEG, reviewFor, usdCentsOfFils, type CampaignFacts, type GuestMatch } from "./zakatLink";
import { ed25519Ok } from "./auth";
import { isOwner } from "./payments/owner";
import { readPayment } from "./payments/server";

const centsOf = (x: number) => Math.round(x * 100);

/** The campaign as it stands now: on chain, its organization, category, review and remaining need. */
export async function campaignFacts(id: number): Promise<CampaignFacts & { title: string }> {
  const [{ getState }, { ended }, { listOrgs }, { canTakeGifts }, { remainingNeed }, { metaById }, { zakatEligible }, { isPublicId }, { readBook }] = await Promise.all([
    import("./server"), import("./chain"), import("./orgs"), import("./orgTypes"), import("./zakatAllocation"), import("./catalog"), import("./zakat"), import("./publicTotals"), import("./zakatReviews"),
  ]);
  const meta = metaById(id);
  const [state, orgs, book] = await Promise.all([getState(0), listOrgs(), readBook()]);
  const c = state.campaigns.find((x) => x.id === id);
  return {
    title: meta?.title ?? `Campaign ${id}`,
    exists: !!c && !!meta,
    closed: !!c && ended(c),
    verified: !!meta && canTakeGifts(orgs, meta.org),
    zakatCategory: !!meta && zakatEligible(meta.category),
    approved: isPublicId(id) || book.reviews.some((r) => r.campaign === id),
    remainingCents: c ? remainingNeed(c.goal, c.raised) : 0,
  };
}

type LinkIn = { wallet?: unknown; choice?: unknown; person?: unknown; target?: unknown; period?: unknown; campaign?: unknown; cents?: unknown; overpay?: unknown; niyyah?: unknown; onBehalf?: unknown };
type Parsed = { wallet: string; choice: "period" | "separate" | "other"; person?: string; toPeriod: boolean; period?: string; campaign: number; cents: number; overpay: boolean };

function parse(b: LinkIn): Parsed {
  const wallet = String(b.wallet ?? "");
  const choice = b.choice === "period" || b.choice === "separate" || b.choice === "other" ? b.choice : null;
  if (!choice) throw new Error("Choose how this payment counts.");
  const person = personOf(b.person);
  if (choice === "other" && (!person || person === DEMO_TRACK)) throw new Error("Choose the person you pay for.");
  // "my period": the giver's own period, or their practice (demo) period
  if (choice === "period" && person && person !== DEMO_TRACK) throw new Error("Choose “Pay for someone else” to count it toward another person's period.");
  const toPeriod = choice === "period" || (choice === "other" && b.target === "period");
  if (choice === "other" && b.target !== "period" && b.target !== "separate") throw new Error("Choose their period or a separate payment for them.");
  const campaign = Math.round(Number(b.campaign));
  const cents = Math.round(Number(b.cents));
  if (!(campaign > 0)) throw new Error("Choose a campaign.");
  if (!Number.isSafeInteger(cents) || cents <= 0) throw new Error("Enter a positive amount.");
  return { wallet, choice, person: choice === "separate" ? undefined : person, toPeriod, period: typeof b.period === "string" ? b.period : undefined, campaign, cents, overpay: b.overpay === true };
}

/** The period a payment will count toward, checked now (ownership is the route's signed-in wallet). */
async function periodNow(p: Parsed) {
  const s: ZakatState = await zakatState(p.wallet, p.person);
  const v = await withGuest(hawlView(s), p.wallet, p.person);
  const gate = periodGate(v);
  // someone else's period: the same reasons, about their period
  if (!gate.ok) throw new Error(p.choice === "other" ? gate.reason.replace(/\byour period\b/g, "their period").replace(/^There is no zakat period\b/, "They have no zakat period") : gate.reason);
  if (p.period && p.period !== v.hawl!.startTx) throw new Error("This period has changed since you chose it. Check the review again.");
  const history = v.history.find((h) => h.current);
  return { s, v, n: history?.n ?? 1, remainingCents: centsOf(v.period.remaining) };
}

/** D: the numbers of the review, all from the server. */
export async function linkReview(b: LinkIn) {
  const p = parse(b);
  const facts = await campaignFacts(p.campaign);
  const problem = campaignProblem(facts, p.cents);
  const out: Record<string, unknown> = { campaign: { id: p.campaign, title: facts.title, remainingCents: facts.remainingCents }, problem, cents: p.cents, choice: p.choice, toPeriod: p.toPeriod };
  if (p.toPeriod) {
    const { v, n, remainingCents } = await periodNow(p);
    const h = v.hawl!;
    out.period = { id: h.startTx, n, startedAt: h.startedAt, dueAt: h.startedAt + v.hawlSecs, estimateCents: centsOf(v.period.estimate), demo: !!h.demo, ...reviewFor(remainingCents, p.cents) };
  }
  return out;
}

/** The record to sign, after every check again. A separate payment for oneself needs none. */
export async function linkPrepare(b: LinkIn) {
  const p = parse(b);
  if (b.niyyah !== true) throw new Error("Confirm your intention (niyyah) to pay zakat first.");
  const facts = await campaignFacts(p.campaign);
  const problem = campaignProblem(facts, p.cents);
  if (problem) throw new Error(problem);
  const amount = (p.cents / 100).toFixed(2);
  if (p.choice === "separate") return { record: null, memo: null };
  if (!p.toPeriod) return prepare({ kind: "once", wallet: p.wallet, person: p.person, niyyah: true, onBehalf: b.onBehalf === true, splits: [{ campaign: p.campaign, amount: amount as unknown as number, kind: "zakat" }] });
  const { s, remainingCents } = await periodNow(p);
  const over = overpayProblem(remainingCents, p.cents, p.overpay);
  if (over) throw new Error(over);
  // the period's fixed estimate is used (lockEstimate), never a new one from this page
  return prepare({ kind: "pay", wallet: p.wallet, person: p.person, balance: s.hawl!.balance, nisab: s.hawl!.nisab, niyyah: true, onBehalf: p.person && p.person !== DEMO_TRACK ? b.onBehalf === true : undefined, splits: [{ campaign: p.campaign, amount: amount as unknown as number, kind: "zakat" }] });
}

/** Just before the signature: the campaign and the period once more. */
export async function linkRecheck(b: LinkIn) {
  const p = parse(b);
  const problem = campaignProblem(await campaignFacts(p.campaign), p.cents);
  if (problem) throw new Error(problem);
  if (p.toPeriod) {
    const { remainingCents } = await periodNow(p);
    const over = overpayProblem(remainingCents, p.cents, p.overpay);
    if (over) throw new Error(over);
  }
  return { ok: true };
}

// ---------------------------------------------------------------- G: guest AED test payments
/**
 * The practice track's view with matched guest payments taken off what is left (and corrections put
 * back). Only the practice track: a personal period is never touched by test money.
 */
export async function withGuest<V extends ReturnType<typeof hawlView>>(v: V, wallet: string, person?: string): Promise<V & { guest?: Awaited<ReturnType<typeof guestSums>> }> {
  if (person !== DEMO_TRACK || !v.hawl) return v;
  const g = await guestSums(wallet, DEMO_TRACK, v.hawl.startTx);
  if (!g.matches.length) return v;
  const remaining = Math.max(0, Math.round(v.period.remaining * 100) - g.netCents) / 100;
  return { ...v, period: { ...v.period, remaining }, guest: g };
}

const matchKey = (payment: string) => WORK_PREFIX + "zmatch:" + payment;
const indexKey = (wallet: string, track: string) => WORK_PREFIX + "zmatch-idx:" + wallet + ":" + track;

/** The practice period's view with what matched guest payments take off it (and put back, corrected). */
export async function guestMatches(wallet: string, track: string): Promise<GuestMatch[]> {
  const ids = (await store.get<string[]>(indexKey(wallet, track))) ?? [];
  const out: GuestMatch[] = [];
  for (const id of ids.slice(-50)) {
    const k = matchKey(id);
    const m = await store.get<GuestMatch>(k);
    if (!m) continue;
    const p = await readPayment(id);
    // refunds and chargebacks append corrections, once per event; nothing is overwritten
    if (p && correctionsFor(m, p).length) {
      out.push(await withKeyLock(k, async () => {
        const cur = (await store.get<GuestMatch>(k)) ?? m;
        const add = correctionsFor(cur, p);
        if (!add.length) return cur;
        const next = { ...cur, corrections: [...cur.corrections, ...add] };
        await store.set(k, next, demoTtl(k));
        return next;
      }));
    } else out.push(m);
  }
  return out;
}

/** The practice period's numbers with guest payments: paid, corrected, and what is left. */
export async function guestSums(wallet: string, track: string, period: string | undefined) {
  const ms = (await guestMatches(wallet, track)).filter((m) => m.period === period);
  return { matches: ms, ...guestNet(ms) };
}

/** The text to sign for a match, with the numbers the server fixed. */
export async function matchDraft(b: { payment?: unknown; wallet?: unknown; track?: unknown }, owner: string | null, session: string | null) {
  const { pay, wallet, track, period, remainingCents } = await matchInputs(b, owner, session);
  const m = { payment: pay.id, wallet, track, period, aedFils: pay.terms.amountFils, usdCents: usdCentsOfFils(pay.terms.amountFils), peg: PEG };
  // what is left of the practice period before this match: a larger payment is said before signing
  return { ...m, campaign: pay.terms.campaign, message: matchMessage(m), remainingCents, overCents: Math.max(0, m.usdCents - remainingCents) };
}

async function matchInputs(b: { payment?: unknown; wallet?: unknown; track?: unknown }, owner: string | null, session: string | null) {
  const id = String(b.payment ?? "");
  const wallet = String(b.wallet ?? "");
  const track = String(b.track ?? "");
  const pay = /^[A-Za-z0-9_-]{24}$/.test(id) ? await readPayment(id) : null;
  let period: string | undefined;
  let periodOk = false;
  let remainingCents = 0;
  if (track === DEMO_TRACK && session === wallet) {
    const v = await withGuest(hawlView(await zakatState(wallet, DEMO_TRACK)), wallet, DEMO_TRACK);
    period = v.hawl?.startTx;
    periodOk = periodGate(v).ok;
    remainingCents = Math.round(v.period.remaining * 100);
  }
  const problem = matchProblem({ payment: pay, owner: !!pay && isOwner(pay, owner), session, wallet, track, periodOk });
  if (problem) throw new Error(problem);
  return { pay: pay!, wallet, track, period: period!, remainingCents };
}

/** G: this browser owns the payment AND the signed-in wallet signed the match: one match per payment. */
export async function matchGuest(b: { payment?: unknown; wallet?: unknown; track?: unknown; signature?: unknown; overpay?: unknown }, owner: string | null, session: string | null) {
  const d = await matchDraft(b, owner, session);
  // the same match again (a retry) is the stored one; it is not counted against what is left twice
  const had = await store.get<GuestMatch>(matchKey(d.payment));
  if (had && had.wallet === d.wallet && had.track === d.track && had.period === d.period) return had;
  const over = overpayProblem(d.remainingCents, d.usdCents, b.overpay === true);
  if (over) throw new Error(over);
  let sig: Uint8Array;
  try { sig = bs58.decode(String(b.signature ?? "")); } catch { throw new Error("Bad signature."); }
  if (sig.length !== 64 || !ed25519Ok(d.wallet, d.message, sig)) throw new Error("The wallet's signature does not match this match record.");
  const m: GuestMatch = { payment: d.payment, wallet: d.wallet, track: d.track, period: d.period, aedFils: d.aedFils, usdCents: d.usdCents, peg: d.peg, campaign: d.campaign, at: Math.floor(Date.now() / 1000), message: d.message, signature: String(b.signature), corrections: [] };
  const k = matchKey(d.payment);
  const saved = await claimOnce({ get: (x) => store.get<GuestMatch>(x), set: (x, v) => store.set(x, v, demoTtl(x)), lock: withKeyLock }, k, m);
  const ik = indexKey(d.wallet, d.track);
  await withKeyLock(ik, async () => {
    const ids = (await store.get<string[]>(ik)) ?? [];
    if (!ids.includes(d.payment)) await store.set(ik, [...ids, d.payment].slice(-50), demoTtl(ik));
  });
  return saved;
}

/** The stored match of this payment, for the browser that made it (with its corrections up to date). */
export async function matchStatus(payment: string, owner: string | null) {
  const pay = /^[A-Za-z0-9_-]{24}$/.test(payment) ? await readPayment(payment) : null;
  if (!pay || !isOwner(pay, owner)) return { match: null };
  const m = await store.get<GuestMatch>(matchKey(payment));
  if (!m) return { match: null };
  const fresh = (await guestMatches(m.wallet, m.track)).find((x) => x.payment === payment) ?? m;
  return { match: { period: fresh.period, track: fresh.track, wallet: fresh.wallet, usdCents: fresh.usdCents, aedFils: fresh.aedFils, peg: fresh.peg, at: fresh.at, corrections: fresh.corrections } };
}
