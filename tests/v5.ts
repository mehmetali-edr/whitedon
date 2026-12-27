// v5 rules: disaster fast path, auditor timeout, signer rotation, close + refunds, deadline.
import anchorPkg from "@anchor-lang/core";
import { createHash } from "crypto";
const anchor: any = anchorPkg;
const BN = anchor.BN;
import { createMint, getOrCreateAssociatedTokenAccount, mintTo, getAccount, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Keypair, PublicKey } from "@solana/web3.js";
import { expect } from "chai";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("whitedon v5", () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const program = anchor.workspace.whitedon as any;
  const conn = provider.connection;
  const payer = (provider.wallet as any).payer;
  const pid = program.programId as PublicKey;

  const signers = [Keypair.generate(), Keypair.generate(), Keypair.generate()];
  const fresh = Keypair.generate();
  const auditor = Keypair.generate();
  const donor = Keypair.generate();
  const donor2 = Keypair.generate();
  const supplier = Keypair.generate();
  let mint: PublicKey, donorAta: PublicKey, donor2Ata: PublicKey, supplierAta: PublicKey;

  const pda = (...seeds: (Buffer | Uint8Array)[]) => PublicKey.findProgramAddressSync(seeds, pid)[0];
  const le = (n: number) => new BN(n).toArrayLike(Buffer, "le", 8);
  const hashOf = (s: string) => createHash("sha256").update(s).digest() as Buffer;
  const C = (id: number) => {
    const campaign = pda(Buffer.from("campaign"), le(id));
    return { campaign, vault: pda(Buffer.from("vault"), campaign.toBuffer()), ext: pda(Buffer.from("ext"), campaign.toBuffer()) };
  };
  const inv = (campaign: PublicKey, h: Buffer) => pda(Buffer.from("invoice"), campaign.toBuffer(), h);
  const donation = (campaign: PublicKey, i: number) => pda(Buffer.from("donation"), campaign.toBuffer(), le(i));

  async function expectErr(p: Promise<any>, name: string) {
    try {
      await p;
      expect.fail("should have failed");
    } catch (e: any) {
      expect(String(e) + JSON.stringify(e?.logs ?? "")).to.include(name);
    }
  }
  async function campaign(id: number, threshold = 2) {
    const c = C(id);
    await program.methods
      .createCampaign(new BN(id), 0, true, new BN(5000e6), `v5 test ${id}`, signers.map((s) => s.publicKey), threshold, auditor.publicKey)
      .accounts({ authority: payer.publicKey, mint, tokenProgram: TOKEN_PROGRAM_ID })
      .rpc();
    await program.methods.initExt().accounts({ payer: payer.publicKey, campaign: c.campaign }).rpc();
    return c;
  }
  const give = (c: ReturnType<typeof C>, who: Keypair, ata: PublicKey, amount: number) =>
    program.methods.donate(new BN(amount), 0).accounts({ donor: who.publicKey, campaign: c.campaign, mint, vault: c.vault, donorToken: ata, tokenProgram: TOKEN_PROGRAM_ID }).signers([who]).rpc();
  const submit = (c: ReturnType<typeof C>, h: Buffer, amount: number) =>
    program.methods.submitInvoice([...h], new BN(amount), supplier.publicKey, "test", "").accounts({ authority: payer.publicKey, campaign: c.campaign }).rpc();
  const approve = (c: ReturnType<typeof C>, h: Buffer, s: Keypair) =>
    program.methods.approve().accounts({ signer: s.publicKey, campaign: c.campaign, invoice: inv(c.campaign, h) }).signers([s]).rpc();
  // the settings account rides along as a remaining account; old clients leave it out
  const execute = (c: ReturnType<typeof C>, h: Buffer, withExt = true) =>
    program.methods.execute().accounts({ payer: payer.publicKey, campaign: c.campaign, invoice: inv(c.campaign, h), mint, vault: c.vault, payeeToken: supplierAta, tokenProgram: TOKEN_PROGRAM_ID })
      .remainingAccounts([...(withExt ? [{ pubkey: c.ext, isSigner: false, isWritable: false }] : []), { pubkey: signerLog(c), isSigner: false, isWritable: false }]).rpc();
  const configure = (c: ReturnType<typeof C>, deadline: number, timeout: number, cap: number, daily: number) =>
    program.methods.configure(new BN(deadline), new BN(timeout), new BN(cap), new BN(daily)).accounts({ authority: payer.publicKey, campaign: c.campaign, mint, ext: c.ext }).rpc();
  const fastPay = (c: ReturnType<typeof C>, h: Buffer, s: Keypair) => {
    const invoice = inv(c.campaign, h);
    return program.methods.fastPay().accounts({ signer: s.publicKey, campaign: c.campaign, ext: c.ext, invoice, fast: pda(Buffer.from("fast"), invoice.toBuffer()), mint, vault: c.vault, payeeToken: supplierAta, tokenProgram: TOKEN_PROGRAM_ID }).signers([s]).rpc();
  };
  const refund = (c: ReturnType<typeof C>, i: number, who: Keypair, ata: PublicKey) => {
    const d = donation(c.campaign, i);
    return program.methods.claimRefund().accounts({ donor: who.publicKey, campaign: c.campaign, ext: c.ext, donation: d, refund: pda(Buffer.from("refund"), d.toBuffer()), mint, vault: c.vault, donorToken: ata, tokenProgram: TOKEN_PROGRAM_ID }).signers([who]).rpc();
  };
  async function propose(c: ReturnType<typeof C>, s: Keypair, kind: number, old: PublicKey, nw: PublicKey) {
    const n = (await program.account.campaignExt.fetch(c.ext)).proposalCount.toNumber();
    const proposal = pda(Buffer.from("proposal"), c.campaign.toBuffer(), le(n));
    await program.methods.propose(kind, old, nw).accounts({ signer: s.publicKey, campaign: c.campaign, vault: c.vault, ext: c.ext, proposal }).remainingAccounts([{ pubkey: signerLog(c), isSigner: false, isWritable: true }]).signers([s]).rpc();
    return proposal;
  }
  const approveProposal = (c: ReturnType<typeof C>, proposal: PublicKey, s: Keypair) =>
    program.methods.approveProposal().accounts({ signer: s.publicKey, campaign: c.campaign, vault: c.vault, ext: c.ext, proposal }).remainingAccounts([{ pubkey: signerLog(c), isSigner: false, isWritable: true }]).signers([s]).rpc();
  // v9: when each seat changed hands; rides along on rotations and payouts
  const signerLog = (c: ReturnType<typeof C>) => pda(Buffer.from("signers"), c.campaign.toBuffer());
  const bal = async (a: PublicKey) => Number((await getAccount(conn, a)).amount);

  before(async () => {
    for (const k of [donor, donor2, auditor, fresh, ...signers]) await conn.confirmTransaction(await conn.requestAirdrop(k.publicKey, 2e9));
    mint = await createMint(conn, payer, payer.publicKey, null, 6);
    donorAta = (await getOrCreateAssociatedTokenAccount(conn, payer, mint, donor.publicKey)).address;
    donor2Ata = (await getOrCreateAssociatedTokenAccount(conn, payer, mint, donor2.publicKey)).address;
    supplierAta = (await getOrCreateAssociatedTokenAccount(conn, payer, mint, supplier.publicKey)).address;
    await mintTo(conn, payer, mint, donorAta, payer, 10_000e6);
    await mintTo(conn, payer, mint, donor2Ata, payer, 10_000e6);
  });

  // The timeout test waits a minute, so its invoice is posted first and checked last.
  const late = hashOf("late-audit");
  let lateC: ReturnType<typeof C>;
  it("auditor timeout: an unaudited invoice is not payable before the timeout", async () => {
    lateC = await campaign(30);
    await give(lateC, donor, donorAta, 500e6);
    await configure(lateC, 0, 60, 0, 0);
    await expectErr(configure(lateC, 0, 59, 0, 0), "BadConfig");
    await expectErr(configure(lateC, 0, 49 * 3600, 0, 0), "BadConfig"); // never longer than the 48 h default
    await submit(lateC, late, 100e6);
    await approve(lateC, late, signers[0]);
    await approve(lateC, late, signers[1]);
    await expectErr(execute(lateC, late), "NotAudited");
  });

  it("fast path: one signer pays a small invoice before the audit, within caps", async () => {
    const c = await campaign(31);
    await give(c, donor, donorAta, 1000e6);
    await expectErr(configure(c, 0, 3600, 600e6, 600e6), "BadConfig"); // over the $500 hard limit
    await configure(c, 0, 3600, 100e6, 150e6);
    const a = hashOf("fast-a"), b = hashOf("fast-b"), big = hashOf("fast-big");
    await submit(c, a, 80e6);
    await submit(c, b, 80e6);
    await submit(c, big, 120e6);
    await expectErr(fastPay(c, a, donor), "NotASigner");
    const before = await bal(supplierAta);
    await fastPay(c, a, signers[1]);
    expect((await bal(supplierAta)) - before).to.eq(80e6);
    const f: any = await program.account.fastPayment.fetch(pda(Buffer.from("fast"), inv(c.campaign, a).toBuffer()));
    expect(f.signer.toBase58()).to.eq(signers[1].publicKey.toBase58());
    await expectErr(fastPay(c, big, signers[0]), "OverFastCap"); // over the per-invoice cap
    await expectErr(fastPay(c, b, signers[0]), "OverFastCap"); // over the daily cap (80 + 80 > 150)
    // audited afterwards, and the result is kept
    await program.methods.audit(64, true).accounts({ auditor: auditor.publicKey, campaign: c.campaign, invoice: inv(c.campaign, a) }).signers([auditor]).rpc();
    const i: any = await program.account.invoice.fetch(inv(c.campaign, a));
    expect(Object.keys(i.status)[0]).to.eq("paid");
    expect(i.audited).to.eq(true);
    expect(i.aiScore).to.eq(64);
    // a fast path is off until the authority sets caps
    const off = await campaign(32);
    await give(off, donor, donorAta, 100e6);
    const h = hashOf("off");
    await submit(off, h, 10e6);
    await expectErr(fastPay(off, h, signers[0]), "OverFastCap");
  });

  it("signer rotation needs threshold approvals; the old signer is out", async () => {
    const c = await campaign(33);
    const p = await propose(c, signers[0], 0, signers[2].publicKey, fresh.publicKey);
    await expectErr(approveProposal(c, p, signers[0]), "AlreadyApproved");
    let cc: any = await program.account.campaign.fetch(c.campaign);
    expect(cc.signers[2].toBase58()).to.eq(signers[2].publicKey.toBase58()); // one approval is not enough
    await approveProposal(c, p, signers[1]);
    cc = await program.account.campaign.fetch(c.campaign);
    expect(cc.signers[2].toBase58()).to.eq(fresh.publicKey.toBase58());
    expect((await program.account.proposal.fetch(p)).done).to.eq(true);
    await give(c, donor, donorAta, 100e6);
    const h = hashOf("rot");
    await submit(c, h, 10e6);
    await expectErr(approve(c, h, signers[2]), "NotASigner");
    await approve(c, h, fresh);
    // a PDA can be a signer too (a Squads vault is one): any key that is not already listed
    const squadsLike = pda(Buffer.from("anything"));
    const p2 = await propose(c, signers[0], 0, fresh.publicKey, squadsLike);
    await approveProposal(c, p2, signers[1]);
    cc = await program.account.campaign.fetch(c.campaign);
    expect(cc.signers[2].toBase58()).to.eq(squadsLike.toBase58());
    await expectErr(propose(c, signers[0], 0, signers[1].publicKey, signers[0].publicKey), "BadSigners");
  });

  it("close by signers: pending invoices die, donors get a pro-rata refund once", async () => {
    const c = await campaign(34);
    await give(c, donor, donorAta, 600e6); // receipt 0
    await give(c, donor2, donor2Ata, 400e6); // receipt 1
    const paid = hashOf("close-paid"), pending = hashOf("close-pending");
    await submit(c, paid, 500e6);
    await program.methods.audit(10, false).accounts({ auditor: auditor.publicKey, campaign: c.campaign, invoice: inv(c.campaign, paid) }).signers([auditor]).rpc();
    await approve(c, paid, signers[0]);
    await approve(c, paid, signers[1]);
    await execute(c, paid);
    await submit(c, pending, 100e6);
    await expectErr(refund(c, 0, donor, donorAta), "NotClosed");
    const p = await propose(c, signers[1], 1, PublicKey.default, PublicKey.default);
    await approveProposal(c, p, signers[2]);
    const e: any = await program.account.campaignExt.fetch(c.ext);
    expect(e.closed).to.eq(true);
    expect(e.refundPool.toNumber()).to.eq(500e6);
    await approve(c, pending, signers[0]);
    await approve(c, pending, signers[1]);
    await program.methods.audit(5, false).accounts({ auditor: auditor.publicKey, campaign: c.campaign, invoice: inv(c.campaign, pending) }).signers([auditor]).rpc();
    await expectErr(execute(c, pending), "CampaignClosed");
    await expectErr(execute(c, pending, false), "CampaignClosed"); // leaving the settings out does not help
    await program.methods.voidInvoice().accounts({ campaign: c.campaign, ext: c.ext, invoice: inv(c.campaign, pending) }).rpc();
    expect(Object.keys((await program.account.invoice.fetch(inv(c.campaign, pending))).status)[0]).to.eq("voided");

    const b1 = await bal(donorAta), b2 = await bal(donor2Ata);
    await expectErr(refund(c, 0, donor2, donor2Ata), "NotYourDonation");
    await refund(c, 0, donor, donorAta);
    await refund(c, 1, donor2, donor2Ata);
    expect((await bal(donorAta)) - b1).to.eq(300e6); // 600 × 500 / 1000
    expect((await bal(donor2Ata)) - b2).to.eq(200e6); // 400 × 500 / 1000
    await expectErr(refund(c, 0, donor, donorAta), "already in use");
    // v9: a closed campaign takes no new gifts (web, Blink and Solana Pay use the same instruction)
    await expectErr(give(c, donor, donorAta, 50e6), "CampaignClosed");
    expect((await bal(c.vault))).to.eq(0);
  });

  it("the authority can close its own campaign; nothing reopens it", async () => {
    const c = await campaign(35);
    await program.methods.closeCampaign().accounts({ authority: payer.publicKey, campaign: c.campaign, vault: c.vault, ext: c.ext }).rpc();
    await expectErr(configure(c, 0, 3600, 0, 0), "CampaignClosed");
    await expectErr(propose(c, signers[0], 0, signers[2].publicKey, fresh.publicKey), "CampaignClosed");
  });

  it("deadline: refunds open after it, and payouts stop", async () => {
    const c = await campaign(36);
    await give(c, donor2, donor2Ata, 200e6);
    const now = Math.floor(Date.now() / 1000);
    await configure(c, now + 4, 3600, 0, 0);
    await expectErr(refund(c, 0, donor2, donor2Ata), "NotClosed");
    await sleep(6000);
    const h = hashOf("after-deadline");
    await submit(c, h, 10e6);
    await program.methods.audit(1, false).accounts({ auditor: auditor.publicKey, campaign: c.campaign, invoice: inv(c.campaign, h) }).signers([auditor]).rpc();
    await approve(c, h, signers[0]);
    await approve(c, h, signers[1]);
    await expectErr(execute(c, h, false), "CampaignClosed");
    const b = await bal(donor2Ata);
    await refund(c, 0, donor2, donor2Ata);
    expect((await bal(donor2Ata)) - b).to.eq(200e6);
    await expectErr(configure(c, 0, 3600, 0, 0), "CampaignClosed");
  });

  it("auditor timeout: after it, the invoice needs EVERY signer", async () => {
    await sleep(62_000);
    await expectErr(execute(lateC, late), "NotEnoughApprovals"); // 2 of 3 is not enough without an audit
    await approve(lateC, late, signers[2]);
    await expectErr(execute(lateC, late, false), "NotAudited"); // without the settings the 48 h default applies
    const before = await bal(supplierAta);
    await execute(lateC, late);
    expect((await bal(supplierAta)) - before).to.eq(100e6);
  });

  it("campaigns made before v5 (no settings account) still pay as before", async () => {
    const id = 37;
    const c = C(id);
    await program.methods
      .createCampaign(new BN(id), 0, false, new BN(100e6), "old style", signers.map((s) => s.publicKey), 2, auditor.publicKey)
      .accounts({ authority: payer.publicKey, mint, tokenProgram: TOKEN_PROGRAM_ID })
      .rpc();
    await give(c, donor, donorAta, 50e6);
    const h = hashOf("old");
    await submit(c, h, 20e6);
    await program.methods.audit(1, false).accounts({ auditor: auditor.publicKey, campaign: c.campaign, invoice: inv(c.campaign, h) }).signers([auditor]).rpc();
    await approve(c, h, signers[0]);
    await approve(c, h, signers[1]);
    await execute(c, h);
    expect(Object.keys((await program.account.invoice.fetch(inv(c.campaign, h))).status)[0]).to.eq("paid");
  });
});
