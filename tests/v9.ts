// v9: unused zakat is held at close (the refund formula covers general gifts only), closed
// campaigns take no gifts, the Auditor's hold also closes the fast path, approvals stay with the
// signer who gave them after a seat changes hands, and a receipt's asnaf must match the tag.
import anchorPkg from "@anchor-lang/core";
import { createHash } from "crypto";
const anchor: any = anchorPkg;
const BN = anchor.BN;
import { createMint, getOrCreateAssociatedTokenAccount, mintTo, getAccount, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Keypair, PublicKey } from "@solana/web3.js";
import { expect } from "chai";

describe("whitedon v9 (zakat fund at close, holds, signer history)", () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const program = anchor.workspace.whitedon as any;
  const conn = provider.connection;
  const payer = (provider.wallet as any).payer;
  const pid = program.programId as PublicKey;

  const s0 = Keypair.generate(), s1 = Keypair.generate(), s2 = Keypair.generate(), fresh = Keypair.generate();
  const auditor = Keypair.generate(), zakatDonor = Keypair.generate(), giftDonor = Keypair.generate(), supplier = Keypair.generate();
  let mint: PublicKey, zakatAta: PublicKey, giftAta: PublicKey, supplierAta: PublicKey;

  const pda = (...seeds: (Buffer | Uint8Array)[]) => PublicKey.findProgramAddressSync(seeds, pid)[0];
  const le = (n: number) => new BN(n).toArrayLike(Buffer, "le", 8);
  const h = (s: string | Buffer) => createHash("sha256").update(s).digest() as Buffer;
  const C = (id: number) => {
    const campaign = pda(Buffer.from("campaign"), le(id));
    return {
      campaign, vault: pda(Buffer.from("vault"), campaign.toBuffer()), ext: pda(Buffer.from("ext"), campaign.toBuffer()),
      ledger: pda(Buffer.from("zakat"), campaign.toBuffer()), log: pda(Buffer.from("signers"), campaign.toBuffer()),
    };
  };
  type Camp = ReturnType<typeof C>;
  const inv = (c: Camp, x: Buffer) => pda(Buffer.from("invoice"), c.campaign.toBuffer(), x);
  const donation = (c: Camp, i: number) => pda(Buffer.from("donation"), c.campaign.toBuffer(), le(i));
  const approvalOf = (i: PublicKey, s: PublicKey) => pda(Buffer.from("approval"), i.toBuffer(), s.toBuffer());
  const acc = (k: PublicKey, w = false) => ({ pubkey: k, isSigner: false, isWritable: w });
  const bal = async (a: PublicKey) => Number((await getAccount(conn, a)).amount);

  async function expectErr(p: Promise<any>, name: string) {
    try {
      await p;
      expect.fail("should have failed");
    } catch (e: any) {
      expect(String(e) + JSON.stringify(e?.logs ?? "")).to.include(name);
    }
  }
  async function campaign(id: number, category: number, signers = [s0, s1], threshold = 2) {
    await program.methods
      .createCampaign(new BN(id), category, false, new BN(5000e6), `v9 test ${id}`, signers.map((s) => s.publicKey), threshold, auditor.publicKey)
      .accounts({ authority: payer.publicKey, mint, tokenProgram: TOKEN_PROGRAM_ID })
      .rpc();
    const c = C(id);
    await program.methods.initExt().accounts({ payer: payer.publicKey, campaign: c.campaign }).rpc();
    return c;
  }
  const give = (c: Camp, who: Keypair, ata: PublicKey, amount: number, kind: number) =>
    program.methods.donate(new BN(amount), kind).accounts({ donor: who.publicKey, campaign: c.campaign, mint, vault: c.vault, donorToken: ata, tokenProgram: TOKEN_PROGRAM_ID }).signers([who]).rpc();
  async function submit(c: Camp, name: string, amount: number, hold = false) {
    const x = h(name);
    await program.methods.submitInvoice([...x], new BN(amount), supplier.publicKey, name, "").accounts({ authority: payer.publicKey, campaign: c.campaign }).rpc();
    const i = inv(c, x);
    await program.methods.audit(hold ? 80 : 5, hold).accounts({ auditor: auditor.publicKey, campaign: c.campaign, invoice: i }).signers([auditor]).rpc();
    return i;
  }
  const approve = (c: Camp, i: PublicKey, s: Keypair) => program.methods.approve().accounts({ signer: s.publicKey, campaign: c.campaign, invoice: i }).signers([s]).rpc();
  const approveSigned = (c: Camp, i: PublicKey, s: Keypair) =>
    program.methods.approveSigned().accounts({ signer: s.publicKey, campaign: c.campaign, invoice: i, approval: approvalOf(i, s.publicKey) }).remainingAccounts([acc(c.log)]).signers([s]).rpc();
  const execute = (c: Camp, i: PublicKey, rem: ReturnType<typeof acc>[] = []) =>
    program.methods.execute().accounts({ payer: payer.publicKey, campaign: c.campaign, invoice: i, mint, vault: c.vault, payeeToken: supplierAta, tokenProgram: TOKEN_PROGRAM_ID }).remainingAccounts(rem).rpc();
  const close = (c: Camp, rem: ReturnType<typeof acc>[]) =>
    program.methods.closeCampaign().accounts({ authority: payer.publicKey, campaign: c.campaign, vault: c.vault, ext: c.ext }).remainingAccounts(rem).rpc();
  const refund = (c: Camp, i: number, who: Keypair, ata: PublicKey) => {
    const d = donation(c, i);
    return program.methods.claimRefund().accounts({ donor: who.publicKey, campaign: c.campaign, ext: c.ext, donation: d, refund: pda(Buffer.from("refund"), d.toBuffer()), mint, vault: c.vault, donorToken: ata, tokenProgram: TOKEN_PROGRAM_ID }).remainingAccounts([acc(c.ledger)]).signers([who]).rpc();
  };

  before(async () => {
    for (const k of [s0, s1, s2, fresh, auditor, zakatDonor, giftDonor]) await conn.confirmTransaction(await conn.requestAirdrop(k.publicKey, 2e9));
    mint = await createMint(conn, payer, payer.publicKey, null, 6);
    zakatAta = (await getOrCreateAssociatedTokenAccount(conn, payer, mint, zakatDonor.publicKey)).address;
    giftAta = (await getOrCreateAssociatedTokenAccount(conn, payer, mint, giftDonor.publicKey)).address;
    supplierAta = (await getOrCreateAssociatedTokenAccount(conn, payer, mint, supplier.publicKey)).address;
    await mintTo(conn, payer, mint, zakatAta, payer, 10_000e6);
    await mintTo(conn, payer, mint, giftAta, payer, 10_000e6);
  });

  it("300 zakat + 100 general, 100 general spent: the 300 left is zakat, held, not spread by the refund formula", async () => {
    const c = await campaign(9001, 0);
    await give(c, zakatDonor, zakatAta, 300e6, 1);
    await give(c, giftDonor, giftAta, 100e6, 0);
    const i = await submit(c, "v9-general-100", 100e6);
    for (const s of [s0, s1]) await approve(c, i, s);
    await execute(c, i); // untagged: paid from the general gifts only
    await expectErr(close(c, []), "ZakatLedgerMissing"); // the ledger must ride along
    await close(c, [acc(c.ledger)]);
    const e: any = await program.account.campaignExt.fetch(c.ext);
    expect(e.refundPool.toNumber()).to.eq(0); // nothing of the general gifts is left
    expect(e.refundBase.toNumber()).to.eq(100e6);
    await expectErr(refund(c, 0, zakatDonor, zakatAta), "ZakatHeldForReview");
    await expectErr(refund(c, 1, giftDonor, giftAta), "ZeroAmount");
    expect(await bal(c.vault)).to.eq(300e6); // still the zakat, waiting for a decision
  });

  it("general donors get back only what is left of the general gifts", async () => {
    const c = await campaign(9002, 0);
    await give(c, zakatDonor, zakatAta, 300e6, 1);
    await give(c, giftDonor, giftAta, 200e6, 0);
    const i = await submit(c, "v9-general-100b", 100e6);
    for (const s of [s0, s1]) await approve(c, i, s);
    await execute(c, i);
    await close(c, [acc(c.ledger)]);
    const b = await bal(giftAta);
    await refund(c, 1, giftDonor, giftAta);
    expect((await bal(giftAta)) - b).to.eq(100e6); // 200 x 100 / 200
    expect(await bal(c.vault)).to.eq(300e6);
  });

  it("a closed campaign takes no gifts", async () => {
    const c = await campaign(9003, 1);
    await give(c, giftDonor, giftAta, 10e6, 0);
    await close(c, []);
    await expectErr(give(c, giftDonor, giftAta, 10e6, 0), "CampaignClosed");
  });

  it("an invoice the Auditor held cannot use the one-signer fast path", async () => {
    const c = await campaign(9004, 0);
    await program.methods.configure(new BN(0), new BN(3600), new BN(100e6), new BN(150e6)).accounts({ authority: payer.publicKey, campaign: c.campaign, mint, ext: c.ext }).rpc();
    await give(c, giftDonor, giftAta, 200e6, 0);
    const i = await submit(c, "v9-held", 50e6, true);
    const fastPay = program.methods.fastPay().accounts({ signer: s0.publicKey, campaign: c.campaign, ext: c.ext, invoice: i, fast: pda(Buffer.from("fast"), i.toBuffer()), mint, vault: c.vault, payeeToken: supplierAta, tokenProgram: TOKEN_PROGRAM_ID }).signers([s0]).rpc();
    await expectErr(fastPay, "HeldNotFast");
  });

  it("after a seat changes hands, the old signer's approval no longer counts; the new signer approves for themself", async () => {
    const c = await campaign(9005, 1, [s0, s1, s2], 2);
    await give(c, giftDonor, giftAta, 100e6, 0);
    const i = await submit(c, "v9-rotation", 40e6);
    await approve(c, i, s0);
    await approveSigned(c, i, s2); // seat 2, recorded with s2's key
    // seat 2 goes from s2 to fresh (threshold 2: s0 proposes, s1 approves)
    const n = (await program.account.campaignExt.fetch(c.ext)).proposalCount.toNumber();
    const p = pda(Buffer.from("proposal"), c.campaign.toBuffer(), le(n));
    await program.methods.propose(0, s2.publicKey, fresh.publicKey).accounts({ signer: s0.publicKey, campaign: c.campaign, vault: c.vault, ext: c.ext, proposal: p }).remainingAccounts([acc(c.log, true)]).signers([s0]).rpc();
    await program.methods.approveProposal().accounts({ signer: s1.publicKey, campaign: c.campaign, vault: c.vault, ext: c.ext, proposal: p }).remainingAccounts([acc(c.log, true)]).signers([s1]).rpc();
    // the log is read by the program from remaining accounts (not in the IDL): [disc 8][campaign 32][rotated_at 5 x i64]
    const raw = (await conn.getAccountInfo(c.log))!.data;
    expect(Number(raw.readBigInt64LE(8 + 32 + 2 * 8))).to.be.greaterThan(0);
    expect(Number(raw.readBigInt64LE(8 + 32))).to.eq(0);
    // s2's record is still s2's: the history shows who really approved
    expect((await program.account.approval.fetch(approvalOf(i, s2.publicKey))).signer.toBase58()).to.eq(s2.publicKey.toBase58());
    const rem = [acc(c.ext), acc(c.log), ...[s0, s1, fresh].map((s) => acc(approvalOf(i, s.publicKey)))];
    await expectErr(execute(c, i, [acc(c.ext)]), "SignerLogMissing"); // cannot leave the log out
    await expectErr(execute(c, i, rem), "NotEnoughApprovals"); // seat 2's bit was s2's, not fresh's
    await expectErr(approve(c, i, fresh), "AlreadyApproved"); // the bit alone cannot say who
    await approveSigned(c, i, fresh);
    await execute(c, i, rem);
    expect((await program.account.invoice.fetch(i)).status).to.deep.eq({ paid: {} });
  });

  it("an asnaf tag must come before any approval", async () => {
    const c = await campaign(9008, 0);
    await give(c, zakatDonor, zakatAta, 100e6, 1);
    const i = await submit(c, "v9-late-tag", 30e6);
    await approve(c, i, s0);
    const tag = pda(Buffer.from("asnaf"), i.toBuffer());
    await expectErr(program.methods.tagAsnaf(1).accounts({ authority: payer.publicKey, campaign: c.campaign, invoice: i, tag }).rpc(), "TagAfterApproval");
  });

  it("a receipt's asnaf must match the invoice's tag", async () => {
    const c = await campaign(9006, 0);
    await give(c, zakatDonor, zakatAta, 100e6, 1);
    const i = await submit(c, "v9-tagged", 50e6);
    await program.methods.initZakatLedger().accounts({ payer: payer.publicKey, campaign: c.campaign, ledger: c.ledger }).rpc();
    const tag = pda(Buffer.from("asnaf"), i.toBuffer());
    await program.methods.tagAsnaf(2).accounts({ authority: payer.publicKey, campaign: c.campaign, invoice: i, tag }).rpc();
    for (const s of [s0, s1]) await approve(c, i, s);
    await execute(c, i, [acc(tag), acc(c.ledger, true)]);
    const who = Keypair.generate();
    await conn.confirmTransaction(await conn.requestAirdrop(who.publicKey, 1e9));
    const proof = h(who.publicKey.toBuffer());
    const confirm = (asnaf: number, rem: ReturnType<typeof acc>[]) =>
      program.methods.confirmReceipt([...proof], asnaf).accounts({ recipient: who.publicKey, campaign: c.campaign, invoice: i, receipt: pda(Buffer.from("receipt"), i.toBuffer(), proof) }).remainingAccounts(rem).signers([who]).rpc();
    await expectErr(confirm(2, []), "AsnafMismatch"); // the tag account must ride along
    await expectErr(confirm(1, [acc(tag)]), "AsnafMismatch");
    await confirm(2, [acc(tag)]);
  });

  it("a charity runs zakat from its own wallet: one transaction posts the invoice, opens the ledger and tags it; then approval, payout and the recipient", async () => {
    const charity = Keypair.generate();
    await conn.confirmTransaction(await conn.requestAirdrop(charity.publicKey, 3e9));
    const id = 9007;
    await program.methods.createCampaign(new BN(id), 5, false, new BN(5000e6), "Own-wallet scholarships", [s0.publicKey, s1.publicKey], 2, auditor.publicKey)
      .accounts({ authority: charity.publicKey, mint, tokenProgram: TOKEN_PROGRAM_ID }).signers([charity]).rpc();
    const c = C(id);
    await give(c, zakatDonor, zakatAta, 200e6, 1);
    // as lib/charityInvoices.ts builds it: submit + init ledger + tag, signed by the charity alone
    const x = h("v9-own-wallet");
    const i = inv(c, x);
    const tag = pda(Buffer.from("asnaf"), i.toBuffer());
    const tx = new anchor.web3.Transaction().add(
      await program.methods.submitInvoice([...x], new BN(150e6), supplier.publicKey, "1 x stipend", "").accounts({ authority: charity.publicKey, campaign: c.campaign, invoice: i }).instruction(),
      await program.methods.initZakatLedger().accounts({ payer: charity.publicKey, campaign: c.campaign, ledger: c.ledger }).instruction(),
      await program.methods.tagAsnaf(1).accounts({ authority: charity.publicKey, campaign: c.campaign, invoice: i, tag }).instruction(),
    );
    await provider.sendAndConfirm(tx, [charity]);
    expect((await program.account.asnafTag.fetch(tag)).asnaf).to.eq(1);
    await program.methods.audit(5, false).accounts({ auditor: auditor.publicKey, campaign: c.campaign, invoice: i }).signers([auditor]).rpc();
    for (const s of [s0, s1]) await approveSigned(c, i, s);
    await execute(c, i, [acc(tag), acc(c.ledger, true), acc(c.log), ...[s0, s1].map((s) => acc(approvalOf(i, s.publicKey)))]);
    expect((await program.account.zakatLedger.fetch(c.ledger)).zakatSpent.toNumber()).to.eq(150e6);
    const who = Keypair.generate();
    await conn.confirmTransaction(await conn.requestAirdrop(who.publicKey, 1e9));
    const proof = h(who.publicKey.toBuffer());
    await program.methods.confirmReceipt([...proof], 1).accounts({ recipient: who.publicKey, campaign: c.campaign, invoice: i, receipt: pda(Buffer.from("receipt"), i.toBuffer(), proof) }).remainingAccounts([acc(tag)]).signers([who]).rpc();
  });
});
