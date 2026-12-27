// In-kind giving, server side. Need lists and shipments live in the store (off chain).
// When the charity's depot confirms a delivery (or moves a surplus on), the charity key signs a
// Solana memo transaction, whitedon:inkind-receipt:<sha256 of the receipt record>:<code>, so the
// receipt has the same public "Verify" proof as a cash gift: anyone can hash the record and compare.
import "server-only";
import { createHash } from "node:crypto";
import { SHOWCASE_IDS, campaignName, metaById } from "./catalog";
import { anchorAs } from "./memoServer";
import { memoText } from "./memo";
import { keys } from "./server";
import { store, withKeyLock } from "./store";
import { receiptRecord, redirectRecord, remaining, type InkindState, type Need, type Shipment } from "./inkindTypes";

/** Sample need lists (item = prices.json name). Nothing counts as received until a depot signs for it. */
const [quake, library, mosque, animals, trees] = SHOWCASE_IDS;
const SEED: Need[] = [
  { campaign: quake, item: "Thermal blanket", target: 40, received: 0 },
  { campaign: quake, item: "Family tent (4-person)", target: 12, received: 0 },
  { campaign: quake, item: "Hygiene kit", target: 60, received: 0 },
  { campaign: quake, item: "Food parcel (family, 1 week)", target: 30, received: 0 },
  { campaign: library, item: "Children's book", target: 250, received: 0 },
  { campaign: library, item: "Bookshelf (oak)", target: 6, received: 0 },
  { campaign: mosque, item: "Roof tile bundle", target: 40, received: 0 },
  { campaign: mosque, item: "Roof insulation (m²)", target: 60, received: 0 },
  { campaign: animals, item: "Pet food (15 kg bag)", target: 20, received: 0 },
  { campaign: animals, item: "Insulated kennel", target: 12, received: 0 },
  { campaign: animals, item: "Thermal blanket", target: 15, received: 0 },
  { campaign: trees, item: "Pine / oak sapling", target: 1000, received: 0 },
];

const KEY = "inkind-v6";
export async function readInkind(): Promise<InkindState> {
  return (await store.get<InkindState>(KEY)) ?? { needs: structuredClone(SEED), shipments: [] };
}
const save = (s: InkindState) => store.set(KEY, s);

const city = (campaign: number) => metaById(campaign)?.location.split(",")[0] ?? "the campaign depot";
const title = (campaign: number) => campaignName(campaign);
const place = (campaign: number) => `${title(campaign)} (${city(campaign)})`;

function newCode(s: InkindState) {
  const abc = "ABCDEFGHJKLMNPRSTUVYZ23456789";
  let c = "";
  do c = "WD-" + Array.from({ length: 5 }, () => abc[Math.floor(Math.random() * abc.length)]).join("");
  while (s.shipments.some((x) => x.code === c));
  return c;
}

/** Other campaigns that still need this item, most-needed first. */
export function alternatives(s: InkindState, item: string, except: number) {
  return s.needs
    .filter((n) => n.item === item && n.campaign !== except && metaById(n.campaign))
    .map((n) => ({ campaign: n.campaign, title: title(n.campaign), city: city(n.campaign), left: remaining(s, n.campaign, item) }))
    .filter((a) => a.left > 0)
    .sort((a, b) => b.left - a.left);
}

/** The auditor's look at a pledge before it is accepted: is it still needed here? */
export async function checkPledge(campaign: number, item: string, qty: number) {
  const s = await readInkind();
  const left = remaining(s, campaign, item);
  const alts = alternatives(s, item, campaign);
  if (!s.needs.some((n) => n.campaign === campaign && n.item === item))
    return { ok: false, left: 0, alts, note: `${title(campaign)} does not need ${item.toLowerCase()}.` };
  if (qty <= left) return { ok: true, left, alts, note: `${title(campaign)} still needs ${left} × ${item.toLowerCase()}.` };
  return {
    ok: false,
    left,
    alts,
    note: left > 0
      ? `This campaign needs only ${left} more. The rest would sit in the depot.${alts[0] ? ` ${place(alts[0].campaign)} is waiting for ${alts[0].left}.` : ""}`
      : `This campaign's need for ${item.toLowerCase()} is met.${alts[0] ? ` ${place(alts[0].campaign)} still needs ${alts[0].left}.` : ""}`,
  };
}

async function pledgeUnlocked(donor: string, campaign: number, item: string, qty: number) {
  qty = Math.floor(qty);
  if (!(qty > 0) || qty > 10000) throw new Error("Enter a valid quantity.");
  const chk = await checkPledge(campaign, item, qty);
  if (!chk.ok) throw Object.assign(new Error(chk.note), { alts: chk.alts, left: chk.left });
  const s = await readInkind();
  const sh: Shipment = { code: newCode(s), donor, campaign, item, qty, status: "pledged", createdAt: Date.now(), notes: [`Auditor: ${chk.note}`] };
  s.shipments.push(sh);
  await save(s);
  return sh;
}

async function markShippedUnlocked(donor: string, code: string, tracking: string) {
  const s = await readInkind();
  const sh = s.shipments.find((x) => x.code === code && x.donor === donor);
  if (!sh) throw new Error("Shipment not found for this wallet.");
  if (sh.status !== "pledged") throw new Error("This shipment is already on its way.");
  sh.status = "shipped";
  sh.tracking = tracking.trim().slice(0, 40) || undefined;
  sh.shippedAt = Date.now();
  await save(s);
  return sh;
}

// ---------------------------------------------------------------- charity-signed proofs
const sha = (text: string) => createHash("sha256").update(text).digest("hex");

type ReceiptIn = { code: string; qty: number; condition: "ok" | "damaged" };

/** The depot confirms what arrived. The charity key signs the record hash; surplus is flagged. */
async function receiveUnlocked(i: ReceiptIn) {
  const s0 = await readInkind();
  const sh = s0.shipments.find((x) => x.code === i.code.trim().toUpperCase());
  if (!sh) throw new Error("No shipment with this code.");
  if (sh.status === "received") throw new Error("This shipment was already received.");
  const qty = Math.max(0, Math.floor(i.qty));
  if (qty > 100000) throw new Error("Enter a valid count.");
  const record = receiptRecord({ code: sh.code, campaign: sh.campaign, item: sh.item, qty, condition: i.condition });
  const hash = sha(record);
  const memoTx = await anchorAs(keys.org, memoText("inkind-receipt", hash, sh.code));
  const s = await readInkind();
  const x = s.shipments.find((y) => y.code === sh.code)!;
  if (x.status === "received") throw new Error("This shipment was already received.");
  const n = s.needs.find((y) => y.campaign === x.campaign && y.item === x.item)!;
  const usable = i.condition === "damaged" ? 0 : qty;
  const counted = Math.min(usable, Math.max(0, n.target - n.received));
  const surplus = usable - counted;
  n.received += counted;
  if (qty !== x.qty) x.notes.push(`Auditor: ${x.qty} were pledged, ${qty} arrived.`);
  if (i.condition === "damaged") x.notes.push("Auditor: the depot marked the parcel as damaged; it was not counted against the need.");
  if (surplus > 0) {
    const alt = alternatives(s, x.item, x.campaign)[0];
    x.notes.push(`Auditor: ${surplus} over the need.${alt ? ` Suggestion: ${place(alt.campaign)} is waiting for ${alt.left}.` : " No other campaign needs this item right now."}`);
  }
  Object.assign(x, { status: "received", surplus, receivedQty: qty, condition: i.condition, receivedAt: Date.now(), memoTx, recordHash: hash });
  await save(s);
  return { shipment: x, surplus, alts: alternatives(s, x.item, x.campaign), record };
}

/** Moves the surplus of a received shipment to another campaign that needs the item (also signed). */
async function redirectSurplusUnlocked(code: string, to: number) {
  const s0 = await readInkind();
  const sh = s0.shipments.find((x) => x.code === code);
  if (!sh || sh.status !== "received") throw new Error("The shipment must be received first.");
  if (sh.redirect) throw new Error("The surplus was already moved on.");
  const dest = s0.needs.find((x) => x.campaign === to && x.item === sh.item);
  if (!dest) throw new Error("That campaign does not need this item.");
  const qty = Math.min(sh.surplus ?? 0, Math.max(0, dest.target - dest.received));
  if (!(qty > 0)) throw new Error("There is no surplus to move.");
  const record = redirectRecord({ code: sh.code, from: sh.campaign, to, item: sh.item, qty });
  const hash = sha(record);
  const memoTx = await anchorAs(keys.org, memoText("inkind-redirect", hash, sh.code));
  const s = await readInkind();
  const x = s.shipments.find((y) => y.code === code)!;
  s.needs.find((y) => y.campaign === to && y.item === x.item)!.received += qty;
  x.redirect = { to, qty, at: Date.now(), memoTx, recordHash: hash };
  x.notes.push(`Auditor: ${qty} surplus moved on to ${title(to)}.`);
  await save(s);
  return x;
}

/** A proof for a parcel: the giver's invoice / shipping receipt, or the depot's photo. Only the sha256 is
 *  stored here and anchored on Solana by WhiteDon's key; the depot photo itself (downscaled) is kept apart
 *  so the giver can see it. Each proof can be added once. */
async function addProofUnlocked(code: string, which: "giver" | "depot", sha256: string, kind: "invoice" | "shipping" = "shipping") {
  const s0 = await readInkind();
  const sh = s0.shipments.find((x) => x.code === code);
  if (!sh) throw new Error("No parcel with this shipping code.");
  if (which === "giver" && sh.giverProof) throw new Error("Your receipt for this parcel is already recorded.");
  if (which === "depot" && sh.depotPhoto) throw new Error("The depot photo for this parcel is already recorded.");
  if (which === "depot" && sh.status !== "received") throw new Error("Receive the parcel first, then add its photo.");
  const memoTx = await anchorAs(keys.org, memoText(which === "giver" ? "inkind-giver-proof" : "inkind-depot-photo", sha256, sh.code));
  const s = await readInkind();
  const x = s.shipments.find((y) => y.code === code)!;
  if (which === "giver") x.giverProof = { kind, sha256, at: Date.now(), memoTx };
  else x.depotPhoto = { sha256, at: Date.now(), memoTx };
  await save(s);
  return x;
}
export const addProof = (code: string, which: "giver" | "depot", sha256: string, kind?: "invoice" | "shipping") => withKeyLock(KEY, () => addProofUnlocked(code, which, sha256, kind));

/** For /verify: the receipt records, so a pasted record or its hash can be matched. */
export async function inkindProofs() {
  const s = await readInkind();
  return [
    ...s.shipments.filter((x) => x.recordHash).map((x) => ({ code: x.code, hash: x.recordHash!, tx: x.memoTx!, redirect: x.redirect })),
    ...s.shipments.flatMap((x) => [x.giverProof, x.depotPhoto].filter((p) => p?.memoTx).map((p) => ({ code: x.code, hash: p!.sha256, tx: p!.memoTx!, redirect: undefined }))),
  ];
}

/** read-modify-write of the in-kind state, one save at a time */
export const pledge = (donor: string, campaign: number, item: string, qty: number) => withKeyLock(KEY, () => pledgeUnlocked(donor, campaign, item, qty));

/** read-modify-write of the in-kind state, one save at a time */
export const markShipped = (donor: string, code: string, tracking: string) => withKeyLock(KEY, () => markShippedUnlocked(donor, code, tracking));

/** read-modify-write of the in-kind state, one save at a time */
export const receive = (i: ReceiptIn) => withKeyLock(KEY, () => receiveUnlocked(i));

/** read-modify-write of the in-kind state, one save at a time */
export const redirectSurplus = (code: string, to: number) => withKeyLock(KEY, () => redirectSurplusUnlocked(code, to));
