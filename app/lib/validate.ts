// Input validation for every write API: each route's body is checked against a schema before any
// handler code runs. Schemas are loose (unknown extra fields pass through untouched) but every field a
// handler reads has a type and a size limit.
import "server-only";
import { z } from "zod";

const addr = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, "Invalid Solana address");
const sig = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{64,100}$/, "Invalid transaction signature");
const text = (n: number) => z.string().max(n);
const num = z.union([z.number().finite(), z.string().regex(/^-?\d{1,15}(\.\d{1,9})?$/)]);
const o = <T extends z.ZodRawShape>(shape: T) => z.looseObject(shape);

export const SCHEMAS = {
  zakatReview: o({
    kind: z.enum(["review", "dispute", "resolve"]), campaign: z.number().int(),
    asnaf: z.array(z.number().int().min(1).max(8)).max(8).optional(), method: z.enum(["in-kind goods", "cash to the recipient", "voucher", "service"]).optional(),
    policy: text(300).optional(), reviewer: text(120).optional(), expertName: text(120).optional(), expertRole: text(120).optional(), expertAt: z.number().int().optional(), note: text(600).optional(),
    invoice: addr.optional(), raisedBy: z.enum(["recipient", "donor", "witness", "staff"]).optional(), reason: text(600).optional(), id: text(64).optional(),
  }),
  sign: o({ invoice: addr, signer: addr, action: z.enum(["approve", "veto"]) }),
  withdraw: o({ invoice: addr, reason: text(400).optional(), sig: sig.optional() }),
  charityTag: o({ action: z.literal("tag"), invoice: addr, asnaf: z.number().int().min(1).max(8) }),
  charityInvoice: o({ action: z.literal("build"), campaign: z.number().int(), payee: text(60), qty: num, item: text(120), unit: num, sha256: z.string().regex(/^[0-9a-f]{64}$/, "must be a SHA-256 in hex"), asnaf: z.number().int().min(0).max(8).optional() }),
  orgs: o({
    action: z.enum(["apply-memo", "apply", "apply-demo", "approve-memo", "approve"]),
    name: text(80).optional(), wallet: addr.optional(), licenseNo: text(40).optional(), authority: text(80).optional(), sig: sig.optional(),
  }),
  orders: o({
    action: z.enum(["create", "confirm-wallet", "confirm-code", "confirm-demo", "cancel"]),
    campaign: num.optional(), supplier: num.optional(), id: text(40).optional(), sig: sig.optional(), code: text(12).optional(), reason: text(400).optional(),
    line: z.record(z.string().max(40), z.union([text(200), z.number().finite()])).optional(),
    quotes: z.array(z.record(z.string().max(40), z.union([text(300), z.number().finite(), z.boolean(), z.null()]))).max(10).optional(),
    quoteReason: text(400).optional(),
  }),
  lastmile: o({
    action: z.enum(["create", "confirm"]),
    refKind: z.enum(["invoice", "shipment"]).optional(), ref: text(100).optional(), label: text(160).optional(), expected: num.optional(),
    id: text(40).optional(), count: num.optional(), condition: text(16).optional(), wallet: addr.optional(), signature: text(200).optional(), code: text(16).optional(),
  }),
  inkind: o({
    action: z.enum(["check", "alternatives", "pledge", "ship", "receive", "redirect"]),
    address: addr.optional(), campaign: num.optional(), item: text(120).optional(), qty: num.optional(), code: text(32).optional(),
    tracking: text(120).optional(), condition: text(16).optional(), to: num.optional(),
  }),
  zakat: o({ action: text(32).optional(), wallet: addr.optional() }),
  pilot: o({ name: text(120).optional(), org: text(160).optional(), contact: text(160).optional(), website: text(200).optional(), size: text(40).optional(), kind: text(40).optional(), message: text(2000).optional() }),
  auth: o({ action: text(16).optional(), address: addr.optional(), message: text(1000).optional(), signature: text(200).optional() }),
  account: o({ account: addr }),
  sandbox: o({ action: z.enum(["fund", "audit", "balance", "verify"]), addresses: z.record(z.string().max(16), addr).optional(), invoice: addr.optional() }),
  assistant: o({ text: text(2000), lang: text(8).optional() }),
  campaignAgent: o({
    action: z.enum(["draft", "build", "record"]), text: text(4000).optional(), lang: text(8).optional(),
    draft: o({ title: text(100), category: z.number().int(), urgent: z.boolean(), goalUsd: z.number().finite(), location: text(80), blurb: text(600) }).optional(),
    signers: z.array(text(60)).max(5).optional(), independent: text(60).optional(), id: z.number().int().optional(),
    words: o({ location: text(80), blurb: text(600) }).optional(),
  }),
  demo: o({ step: text(32) }),
  faucet: o({ wallet: addr }),
};

/** Reads and checks a JSON body. Returns the parsed body, or a 400 response to return as is. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function body(req: Request, schema: z.ZodType): Promise<any> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return Response.json({ error: "The request body must be JSON." }, { status: 400 });
  }
  const r = schema.safeParse(raw);
  if (!r.success) {
    const i = r.error.issues[0];
    return Response.json({ error: `Invalid request: ${i.path.join(".") || "body"} ${i.message.toLowerCase()}` }, { status: 400 });
  }
  return r.data;
}
