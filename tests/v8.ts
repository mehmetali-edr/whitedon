// v8 zakat: the zakat sub-vault (zakat only pays asnaf-tagged invoices) and the recipient's
// "I received it" receipt, by wallet or by a one-time code from a desk-verified witness.
import anchorPkg from "@anchor-lang/core";
import { createHash } from "crypto";
const anchor: any = anchorPkg;
const BN = anchor.BN;
import { createMint, getOrCreateAssociatedTokenAccount, mintTo, getAccount, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Keypair, PublicKey } from "@solana/web3.js";
import { expect } from "chai";
/** The desk key the v6 tests set up (same validator); made here when this file runs alone. */
const V6_DESK: Keypair = ((globalThis as any).__wdDesk ??= Keypair.generate());

describe("whitedon v8 (zakat sub-vault, receipts)", () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const program = anchor.workspace.whitedon as any;
  const conn = provider.connection;
  const payer = (provider.wallet as any).payer;
  const pid = program.programId as PublicKey;

  const s0 = Keypair.generate(), s1 = Keypair.generate();
  const auditor = Keypair.generate(), donor = Keypair.generate(), supplier = Keypair.generate();
  const witness = Keypair.generate(), recipient = Keypair.generate(), stranger = Keypair.generate();
  let mint: PublicKey, donorAta: PublicKey, supplierAta: PublicKey;

  const pda = (...seeds: (Buffer | Uint8Array)[]) => PublicKey.findProgramAddressSync(seeds, pid)[0];
  const le = (n: number) => new BN(n).toArrayLike(Buffer, "le", 8);
  const h = (s: string | Buffer) => createHash("sha256").update(s).digest() as Buffer;
  const config = pda(Buffer.from("config"));
  const C = (id: number) => {
    const campaign = pda(Buffer.from("campaign"), le(id));
    return { campaign, vault: pda(Buffer.from("vault"), campaign.toBuffer()), ledger: pda(Buffer.from("zakat"), campaign.toBuffer()) };
  };
  type Camp = ReturnType<typeof C>;
  const inv = (c: Camp, x: Buffer) => pda(Buffer.from("invoice"), c.campaign.toBuffer(), x);
  const tagOf = (i: PublicKey) => pda(Buffer.from("asnaf"), i.toBuffer());
  const receiptOf = (i: PublicKey, proof: Buffer) => pda(Buffer.from("receipt"), i.toBuffer(), proof);
  const acc = (k: PublicKey, w = false) => ({ pubkey: k, isSigner: false, isWritable: w });

  async function expectErr(p: Promise<any>, name: string) {
    try {
      await p;
      expect.fail("should have failed");
    } catch (e: any) {
      expect(String(e) + JSON.stringify(e?.logs ?? "")).to.include(name);
    }
  }
  async function campaign(id: number, category: number) {
    await program.methods
      .createCampaign(new BN(id), category, false, new BN(5000e6), `v8 test ${id}`, [s0.publicKey, s1.publicKey], 2, auditor.publicKey)
      .accounts({ authority: payer.publicKey, mint, tokenProgram: TOKEN_PROGRAM_ID })
      .rpc();
    return C(id);
  }
  const give = (c: Camp, amount: number, kind: number) =>
    program.methods.donate(new BN(amount), kind).accounts({ donor: donor.publicKey, campaign: c.campaign, mint, vault: c.vault, donorToken: donorAta, tokenProgram: TOKEN_PROGRAM_ID }).signers([donor]).rpc();
  /** Submit, audit and approve: ready to pay. */
  /** posted and audited, not approved yet (an asnaf tag goes here, before any approval) */
  async function posted(c: Camp, name: string, amount: number) {
    const x = h(name);
    await program.methods.submitInvoice([...x], new BN(amount), supplier.publicKey, name, "").accounts({ authority: payer.publicKey, campaign: c.campaign }).rpc();
    const i = inv(c, x);
    await program.methods.audit(5, false).accounts({ auditor: auditor.publicKey, campaign: c.campaign, invoice: i }).signers([auditor]).rpc();
    return i;
  }
  const approveBoth = async (c: Camp, i: PublicKey) => { for (const s of [s0, s1]) await program.methods.approve().accounts({ signer: s.publicKey, campaign: c.campaign, invoice: i }).signers([s]).rpc(); };
  async function ready(c: Camp, name: string, amount: number) {
    const i = await posted(c, name, amount);
    await approveBoth(c, i);
    return i;
  }
  const execute = (c: Camp, i: PublicKey, rem: { pubkey: PublicKey; isSigner: boolean; isWritable: boolean }[] = []) =>
    program.methods.execute().accounts({ payer: payer.publicKey, campaign: c.campaign, invoice: i, mint, vault: c.vault, payeeToken: supplierAta, tokenProgram: TOKEN_PROGRAM_ID }).remainingAccounts(rem).rpc();
  const tag = (c: Camp, i: PublicKey, asnaf: number) => program.methods.tagAsnaf(asnaf).accounts({ authority: payer.publicKey, campaign: c.campaign, invoice: i, tag: tagOf(i) }).rpc();
  const ledger = (c: Camp) => program.account.zakatLedger.fetch(c.ledger);

  before(async () => {
    for (const k of [s0, s1, auditor, donor, witness, recipient, stranger]) await conn.confirmTransaction(await conn.requestAirdrop(k.publicKey, 2e9));
    mint = await createMint(conn, payer, payer.publicKey, null, 6);
    donorAta = (await getOrCreateAssociatedTokenAccount(conn, payer, mint, donor.publicKey)).address;
    supplierAta = (await getOrCreateAssociatedTokenAccount(conn, payer, mint, supplier.publicKey)).address;
    await mintTo(conn, payer, mint, donorAta, payer, 10_000e6);
    // the desk (set up by the v6 tests, or here when this file runs alone) verifies a real witness
    if (!(await conn.getAccountInfo(config))) {
      const programData = PublicKey.findProgramAddressSync([pid.toBuffer()], new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111"))[0];
      await program.methods.initConfig(V6_DESK.publicKey, Keypair.generate().publicKey).accounts({ payer: payer.publicKey, config, program: pid, programData }).rpc();
    }
    const wreg = pda(Buffer.from("witness"), witness.publicKey.toBuffer());
    await program.methods.applyWitness("Village headman", "Distribution point", "Malatya").accounts({ wallet: witness.publicKey, witness: wreg }).signers([witness]).rpc();
    await program.methods.verifyEntry(2, true).accounts({ desk: V6_DESK.publicKey, config, entry: wreg }).signers([V6_DESK]).rpc();
  });

  it("zakat cannot pay an untagged invoice; other gifts can", async () => {
    const c = await campaign(8001, 0);
    await give(c, 300e6, 1); // zakat
    await give(c, 100e6, 0); // sadaqah
    // 150 > the 100 of non-zakat money: refused, even though the vault holds 400
    const big = await ready(c, "v8-untagged-big", 150e6);
    await expectErr(execute(c, big), "ZakatNeedsAsnaf");
    // 80 fits the non-zakat money
    const small = await ready(c, "v8-untagged-small", 80e6);
    await execute(c, small);
    // now only 20 of non-zakat money is left
    const next = await ready(c, "v8-untagged-next", 30e6);
    await expectErr(execute(c, next), "ZakatNeedsAsnaf");
  });

  it("a tagged invoice spends zakat, recorded in the ledger", async () => {
    const c = C(8001);
    // the untagged invoice the signers already approved can no longer be tagged
    await expectErr(tag(c, inv(c, h("v8-untagged-big")), 2), "TagAfterApproval");
    const big = await posted(c, "v8-tagged-big", 150e6);
    await expectErr(tag(c, big, 0), "BadAsnaf");
    await expectErr(tag(c, big, 9), "BadAsnaf");
    await expectErr(
      program.methods.tagAsnaf(1).accounts({ authority: stranger.publicKey, campaign: c.campaign, invoice: big, tag: tagOf(big) }).signers([stranger]).rpc(),
      "ConstraintHasOne"
    );
    await tag(c, big, 2); // masakin
    await approveBoth(c, big);
    // paying a tagged invoice needs the ledger
    await expectErr(execute(c, big, [acc(tagOf(big))]), "ZakatLedgerMissing");
    await program.methods.initZakatLedger().accounts({ payer: payer.publicKey, campaign: c.campaign, ledger: c.ledger }).rpc();
    await expectErr(execute(c, big, [acc(tagOf(big)), acc(c.ledger)]), "ZakatLedgerMissing"); // read-only ledger
    await execute(c, big, [acc(tagOf(big)), acc(c.ledger, true)]);
    expect((await ledger(c)).zakatSpent.toNumber()).to.eq(150e6);
    // with the ledger, the untagged 30 still sees only 20 of non-zakat money
    const next = inv(c, h("v8-untagged-next"));
    await expectErr(execute(c, next, [acc(c.ledger, true)]), "ZakatNeedsAsnaf");
    // the rest of the zakat (150) can pay another tagged invoice; past it, only the 20 of other money
    const rest = await posted(c, "v8-tagged-rest", 170e6);
    await tag(c, rest, 1);
    await approveBoth(c, rest);
    await execute(c, rest, [acc(tagOf(rest)), acc(c.ledger, true)]);
    expect((await ledger(c)).zakatSpent.toNumber()).to.eq(300e6);
    const cc: any = await program.account.campaign.fetch(c.campaign);
    expect(cc.spent.toNumber()).to.eq(400e6);
    expect(Number((await getAccount(conn, c.vault)).amount)).to.eq(0);
  });

  it("only zakat campaigns tag asnaf or keep a ledger; a campaign without zakat is unchanged", async () => {
    const c = await campaign(8002, 2); // mosque: sadaqah only
    await give(c, 100e6, 0);
    const i = await ready(c, "v8-mosque", 60e6);
    await expectErr(tag(c, i, 1), "ZakatNotEligible");
    await expectErr(program.methods.initZakatLedger().accounts({ payer: payer.publicKey, campaign: c.campaign, ledger: c.ledger }).rpc(), "ZakatNotEligible");
    await execute(c, i);
  });

  it("the recipient confirms with their wallet: only a hash and the asnaf are stored", async () => {
    const c = C(8001);
    const paid = inv(c, h("v8-tagged-big"));
    const pending = inv(c, h("v8-untagged-next"));
    const proof = h(recipient.publicKey.toBuffer());
    const confirm = (i: PublicKey, p: Buffer, asnaf: number, who = recipient) =>
      program.methods.confirmReceipt([...p], asnaf).accounts({ recipient: who.publicKey, campaign: c.campaign, invoice: i, receipt: receiptOf(i, p) }).remainingAccounts([acc(tagOf(i))]).signers([who]).rpc();
    await expectErr(confirm(pending, proof, 2), "NotPending");
    await expectErr(confirm(paid, proof, 0), "BadAsnaf");
    await expectErr(confirm(paid, h("someone else"), 2), "BadProof");
    await confirm(paid, proof, 2);
    const r: any = await program.account.receipt.fetch(receiptOf(paid, proof));
    expect(r.confirmed).to.eq(true);
    expect(r.asnaf).to.eq(2);
    expect(Buffer.from(r.proof).equals(proof)).to.eq(true);
    await expectErr(confirm(paid, proof, 2), "already in use");
  });

  it("or with a one-time code from a verified witness", async () => {
    const c = C(8001);
    const paid = inv(c, h("v8-tagged-rest"));
    const code = Buffer.from("WD-7Q4K-93XM");
    const proof = h(code);
    const issue = (who: Keypair) =>
      program.methods.issueReceiptCode([...proof], 1).accounts({ witness: who.publicKey, witnessReg: pda(Buffer.from("witness"), who.publicKey.toBuffer()), campaign: c.campaign, invoice: paid, receipt: receiptOf(paid, proof) }).remainingAccounts([acc(tagOf(paid))]).signers([who]).rpc();
    await expectErr(issue(stranger), "AccountNotInitialized");
    await issue(witness);
    const redeem = (x: Buffer) => program.methods.redeemReceiptCode(x).accounts({ payer: stranger.publicKey, receipt: receiptOf(paid, proof) }).signers([stranger]).rpc();
    expect((await program.account.receipt.fetch(receiptOf(paid, proof))).confirmed).to.eq(false);
    await expectErr(redeem(Buffer.from("WD-0000-0000")), "BadProof");
    await redeem(code);
    const r: any = await program.account.receipt.fetch(receiptOf(paid, proof));
    expect(r.confirmed && r.byCode).to.eq(true);
    await expectErr(redeem(code), "BadProof"); // one time only
  });
});
