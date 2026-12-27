// Invoices of a campaign the charity runs from its OWN wallet. The server checks the role, the payee
// and the file's fingerprint, builds one unsigned submit_invoice and hands it back; it never signs for
// the charity. Once the invoice is on Solana, the file itself comes in: its SHA-256 must be the hash on
// chain. Then the fingerprint is recorded and the AI Auditor (its own key) reviews invoice and file.
import "server-only";
import { createHash } from "node:crypto";
import { Keypair, PublicKey, Transaction, VersionedTransaction } from "@solana/web3.js";
import { auditInvoice } from "./auditor";
import { asnafTagPda, ended, invoicePda, ruleAccounts, toUnits, zakatLedgerPda, type AuditNote } from "./chain";
import { zakatEligible } from "./zakat";
import { findByHash, recordInvoiceFile } from "./evidence";
import { programError } from "./errors";
import { listMetas, saveMeta } from "./invoiceMeta";
import { invoiceLine, payeeProblem } from "./ownCampaign";
import { conn, getState, programAs } from "./server";

const MIN_SOL = 5_000_000; // rent for the invoice account, plus the fee
const DUP = "This exact file was already submitted. An invoice can only be paid once.";

async function campaignOf(me: string, id: number) {
  const state = await getState(0);
  const c = state.campaigns.find((x) => x.id === id);
  if (!c) throw new Error("Unknown campaign.");
  if (c.authority !== me) throw new Error("Only the wallet that runs this campaign can post its invoices.");
  return { state, c };
}

export async function buildInvoice(me: string, b: { campaign: number; qty: unknown; item: unknown; unit: unknown; payee: string; sha256: string; asnaf?: unknown }) {
  const { state, c } = await campaignOf(me, Number(b.campaign));
  if (ended(c)) throw new Error("This campaign has ended, so no more invoices can be paid.");
  const l = invoiceLine(b);
  if ("error" in l) throw new Error(l.error);
  const bad = payeeProblem(b.payee, c, state.registry);
  if (bad) throw new Error(bad);
  if ((await findByHash(b.sha256)) || state.invoices.some((i) => i.hash === b.sha256)) throw new Error(DUP);
  const authority = new PublicKey(me), camp = new PublicKey(c.pda), payee = new PublicKey(b.payee), hash = Buffer.from(b.sha256, "hex");
  if ((await conn.getBalance(authority)) < MIN_SOL) throw new Error("Your wallet needs about 0.005 devnet SOL to post an invoice (rent and the network fee).");
  const invoice = invoicePda(camp, hash);
  // zakat campaigns: the charity names the class of recipients (asnaf) this purchase serves, its own
  // assessment; only a tagged invoice may be paid from the zakat. The ledger is created on first use.
  const asnaf = Math.round(Number(b.asnaf ?? 0)) || 0;
  const zakatCampaign = zakatEligible(c.category);
  if (asnaf && (!zakatCampaign || asnaf < 1 || asnaf > 8)) throw new Error("Only zakat campaigns take an asnaf class, 1 to 8.");
  const p = programAs(Keypair.generate()); // only encodes the instructions; this key signs nothing
  const tx = new Transaction().add(
    await p.methods.submitInvoice([...hash], toUnits(l.total), payee, l.description, `sha256:${b.sha256}`)
      .accounts({ authority, campaign: camp, invoice })
      .remainingAccounts(ruleAccounts(camp, payee, c.rules?.independent))
      .instruction()
  );
  if (asnaf) {
    if (!(await conn.getAccountInfo(zakatLedgerPda(camp)))) tx.add(await p.methods.initZakatLedger().accounts({ payer: authority, campaign: camp, ledger: zakatLedgerPda(camp) }).instruction());
    tx.add(await p.methods.tagAsnaf(asnaf).accounts({ authority, campaign: camp, invoice, tag: asnafTagPda(invoice) }).instruction());
  }
  tx.feePayer = authority;
  tx.recentBlockhash = (await conn.getLatestBlockhash("confirmed")).blockhash;
  const sim = await conn.simulateTransaction(new VersionedTransaction(tx.compileMessage()), { sigVerify: false, replaceRecentBlockhash: true });
  if (sim.value.err) throw new Error(programError(new Error((sim.value.logs ?? []).join("\n").match(/Error Message: ([^\n]+)/)?.[1] ?? "Solana would refuse this invoice. Try again in a moment.")));
  return { invoice: invoice.toBase58(), description: l.description, total: l.total, asnaf, transaction: tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64") };
}

/** Tags an invoice that is ALREADY on Solana with an asnaf class, so the program may pay it from the
 *  zakat. Only while it is pending, only once (the tag account cannot be made twice), only by the
 *  wallet that runs the campaign; the zakat ledger is opened in the same transaction if needed. */
export async function buildTag(me: string, b: { invoice: string; asnaf: number }) {
  const state = await getState(0);
  const inv = state.invoices.find((i) => i.pda === b.invoice);
  if (!inv) throw new Error("Unknown invoice.");
  const { c } = await campaignOf(me, inv.campaign);
  if (!zakatEligible(c.category)) throw new Error("Only zakat campaigns (disaster relief, scholarships) take an asnaf class.");
  if (inv.status !== "pending") throw new Error("Only an invoice that is still waiting can be tagged; this one is " + inv.status + ".");
  if (inv.asnaf) throw new Error("This invoice already has an asnaf tag; a tag cannot be changed.");
  // the signers must know it is zakat when they approve: no tag once any approval exists
  if (inv.approvals.length > 0) throw new Error("Signers have already approved this invoice, so it can no longer be tagged for zakat. Withdraw it and post it again with the tag.");
  const asnaf = Math.round(Number(b.asnaf));
  if (!(asnaf >= 1 && asnaf <= 8)) throw new Error("Choose an asnaf class, 1 to 8.");
  const authority = new PublicKey(me), camp = new PublicKey(c.pda), invoice = new PublicKey(inv.pda);
  const p = programAs(Keypair.generate()); // only encodes the instructions; this key signs nothing
  const tx = new Transaction();
  if (!(await conn.getAccountInfo(zakatLedgerPda(camp)))) tx.add(await p.methods.initZakatLedger().accounts({ payer: authority, campaign: camp, ledger: zakatLedgerPda(camp) }).instruction());
  tx.add(await p.methods.tagAsnaf(asnaf).accounts({ authority, campaign: camp, invoice, tag: asnafTagPda(invoice) }).instruction());
  tx.feePayer = authority;
  tx.recentBlockhash = (await conn.getLatestBlockhash("confirmed")).blockhash;
  const sim = await conn.simulateTransaction(new VersionedTransaction(tx.compileMessage()), { sigVerify: false, replaceRecentBlockhash: true });
  if (sim.value.err) throw new Error(programError(new Error((sim.value.logs ?? []).join("\n").match(/Error Message: ([^\n]+)/)?.[1] ?? "Solana would refuse this tag. Try again in a moment.")));
  return { invoice: inv.pda, asnaf, transaction: tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64") };
}

export async function recordInvoice(me: string, pda: string, file: { name: string; mime: string; bytes: Buffer }, words: { invoiceNo?: string; date?: string; ettn?: string }) {
  const inv0 = (await getState(0)).invoices.find((i) => i.pda === pda);
  if (!inv0) throw new Error("The invoice is not on Solana yet. Wait a few seconds and try again.");
  const { state, c } = await campaignOf(me, inv0.campaign);
  const inv = state.invoices.find((i) => i.pda === pda) ?? inv0;
  const sha256 = createHash("sha256").update(file.bytes).digest("hex");
  if (sha256 !== inv.hash) throw new Error("This is not the file whose fingerprint is on Solana for this invoice.");
  const known = await findByHash(sha256);
  if (known && known.invoice !== pda) throw new Error(DUP);
  if (!known) {
    // Written once, with the file: later calls cannot change what the Auditor was told.
    const metas = await listMetas();
    if (!metas[pda]?.date)
      await saveMeta(pda, {
        invoiceNo: String(words.invoiceNo ?? "").trim().slice(0, 30),
        // the tax number the registry holds for this payee, not one typed by the charity
        vkn: state.registry?.suppliers.find((s) => s.wallet === inv.payee)?.vkn ?? "",
        date: /^\d{4}-\d{2}-\d{2}$/.test(String(words.date ?? "")) ? String(words.date) : new Date(inv.time * 1000).toISOString().slice(0, 10),
        ettn: String(words.ettn ?? "").trim().slice(0, 36) || undefined,
      });
    // the transaction that created the invoice account, read from Solana rather than from the request
    const tx = (await conn.getSignaturesForAddress(new PublicKey(pda), { limit: 50 }, "confirmed").catch(() => [])).filter((s) => !s.err).at(-1)?.signature ?? "";
    await recordInvoiceFile({ campaign: c.id, invoice: pda, name: file.name, mime: file.mime, size: file.bytes.length, sha256, tx, signer: me });
  }
  let note: AuditNote | null = inv.note ?? null;
  if (inv.status === "pending" && (!known || !inv.audited)) note = await auditInvoice(inv, state, { mime: file.mime, bytes: file.bytes }).catch((e) => (console.warn("[charity-invoice] audit failed:", (e as Error).message), null));
  return { sha256, note };
}
